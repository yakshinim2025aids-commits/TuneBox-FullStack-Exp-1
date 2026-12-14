import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.CLIENT_URL || 'http://localhost:5173' } });
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json());

const songSchema = new mongoose.Schema({ title:String, artist:String, album:String, genre:String, cover:String, audioUrl:String, plays:{type:Number,default:0} }, {timestamps:true});
const userSchema = new mongoose.Schema({ name:String, email:{type:String,unique:true}, password:String, favorites:[String], playlists:[{name:String, description:String, songs:[String], isPublic:{type:Boolean,default:false}}] }, {timestamps:true});
const Song = mongoose.model('Song', songSchema);
const User = mongoose.model('User', userSchema);

const demoSongs = [
 { _id:'demo-1', title:'Midnight City', artist:'M83', album:'Hurry Up, We\'re Dreaming', genre:'Electronic', cover:'https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=600', audioUrl:'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', plays:9821 },
 { _id:'demo-2', title:'Golden Hour', artist:'JVKE', album:'this is what ____ feels like', genre:'Pop', cover:'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600', audioUrl:'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3', plays:8750 },
 { _id:'demo-3', title:'Weightless', artist:'Marconi Union', album:'Weightless', genre:'Ambient', cover:'https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=600', audioUrl:'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3', plays:7432 },
 { _id:'demo-4', title:'Electric Feel', artist:'MGMT', album:'Oracular Spectacular', genre:'Indie', cover:'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=600', audioUrl:'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3', plays:6910 },
 { _id:'demo-5', title:'Ocean Drive', artist:'Duke Dumont', album:'EP1', genre:'Electronic', cover:'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=600', audioUrl:'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3', plays:6210 },
 { _id:'demo-6', title:'Sunset Lover', artist:'Petit Biscuit', album:'Presence', genre:'Chill', cover:'https://images.unsplash.com/photo-1500534623283-312aade485b7?w=600', audioUrl:'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3', plays:5900 }
];
const demoUsers = new Map();
const tokenFor = user => jwt.sign({ id:user._id || user.id, email:user.email }, process.env.JWT_SECRET || 'dev-secret-change-me', { expiresIn:'7d' });
const auth = async (req,res,next) => { try { const token=(req.headers.authorization||'').replace('Bearer ',''); const data=jwt.verify(token, process.env.JWT_SECRET || 'dev-secret-change-me'); req.user=await User.findById(data.id); if(!req.user) req.user=demoUsers.get(data.id); if(!req.user) return res.status(401).json({message:'User not found'}); next(); } catch { res.status(401).json({message:'Please sign in to continue'}); } };

app.get('/api/health', (_,res)=>res.json({status:'ok', service:'TuneBox API'}));
app.post('/api/auth/register', async (req,res)=>{ try { const {name,email,password}=req.body; if(!name||!email||!password||password.length<6) return res.status(400).json({message:'Name, valid email and password (6+ characters) are required'}); const normalized=email.toLowerCase(); let user; if(mongoose.connection.readyState===1){ if(await User.findOne({email:normalized})) return res.status(409).json({message:'Email already registered'}); user=await User.create({name,email:normalized,password:await bcrypt.hash(password,10)}); } else { if([...demoUsers.values()].some(u=>u.email===normalized)) return res.status(409).json({message:'Email already registered'}); user={id:`local-${Date.now()}`,name,email:normalized,password:await bcrypt.hash(password,10),favorites:[],playlists:[]}; demoUsers.set(user.id,user); } res.status(201).json({token:tokenFor(user),user:{id:user._id||user.id,name:user.name,email:user.email,favorites:user.favorites,playlists:user.playlists},storage:mongoose.connection.readyState===1?'mongodb':'temporary-memory'}); } catch(e){res.status(500).json({message:e.message});} });
app.post('/api/auth/login', async (req,res)=>{ const email=(req.body.email||'').toLowerCase(); let user=mongoose.connection.readyState===1?await User.findOne({email}):[...demoUsers.values()].find(u=>u.email===email); if(!user||!(await bcrypt.compare(req.body.password||'',user.password))) return res.status(401).json({message:'Incorrect email or password'}); res.json({token:tokenFor(user),user:{id:user._id||user.id,name:user.name,email:user.email,favorites:user.favorites,playlists:user.playlists}}); });
app.get('/api/songs', async (req,res)=>{ const q=(req.query.q||'').toLowerCase(); const songs=mongoose.connection.readyState===1?await Song.find():demoSongs; res.json(songs.filter(s=>[s.title,s.artist,s.album,s.genre].some(v=>(v||'').toLowerCase().includes(q))).sort((a,b)=>b.plays-a.plays)); });
app.get('/api/songs/trending', async (_,res)=>{ const songs=mongoose.connection.readyState===1?await Song.find().sort({plays:-1}).limit(6):demoSongs; res.json(songs.sort((a,b)=>b.plays-a.plays).slice(0,6)); });
app.post('/api/songs/:id/play', async (req,res)=>{ let song; if(mongoose.connection.readyState===1){ song=await Song.findByIdAndUpdate(req.params.id,{$inc:{plays:1}},{new:true}); } else { song=demoSongs.find(s=>s._id===req.params.id); if(song) song.plays++; } if(!song) return res.status(404).json({message:'Song not found'}); io.emit('trending:update', mongoose.connection.readyState===1?await Song.find().sort({plays:-1}).limit(6):demoSongs.sort((a,b)=>b.plays-a.plays).slice(0,6)); res.json(song); });
app.get('/api/me',auth,(req,res)=>res.json({id:req.user._id||req.user.id,name:req.user.name,email:req.user.email,favorites:req.user.favorites,playlists:req.user.playlists}));
app.post('/api/me/favorites/:songId',auth,async(req,res)=>{ const list=req.user.favorites||[]; req.user.favorites=list.includes(req.params.songId)?list.filter(x=>x!==req.params.songId):[...list,req.params.songId]; await req.user.save?.(); res.json({favorites:req.user.favorites}); });
app.post('/api/me/playlists',auth,async(req,res)=>{ const {name,description=''}=req.body; if(!name?.trim()) return res.status(400).json({message:'Playlist name is required'}); req.user.playlists.push({name:name.trim(),description,songs:[],isPublic:false}); await req.user.save?.(); res.status(201).json({playlists:req.user.playlists}); });
app.post('/api/me/playlists/:index/songs/:songId',auth,async(req,res)=>{ const playlist=req.user.playlists[Number(req.params.index)]; if(!playlist) return res.status(404).json({message:'Playlist not found'}); if(!playlist.songs.includes(req.params.songId)) playlist.songs.push(req.params.songId); await req.user.save?.(); res.json({playlists:req.user.playlists}); });
app.get('/api/shared/:userId/:index',async(req,res)=>{ let user=mongoose.connection.readyState===1?await User.findById(req.params.userId):demoUsers.get(req.params.userId); const playlist=user?.playlists?.[Number(req.params.index)]; if(!playlist||!playlist.isPublic) return res.status(404).json({message:'Shared playlist not found'}); res.json({name:playlist.name,description:playlist.description,songs:playlist.songs}); });

io.on('connection',socket=>{ socket.emit('connected',{message:'Live trending updates enabled'}); });
const PORT=process.env.PORT||5000;
if(process.env.MONGODB_URI){ mongoose.connect(process.env.MONGODB_URI).then(()=>console.log('MongoDB connected')).catch(err=>console.warn('MongoDB unavailable; using temporary demo mode:',err.message)); }
server.listen(PORT,()=>console.log(`TuneBox API running on http://localhost:${PORT}`));
