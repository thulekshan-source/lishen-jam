import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../dist');

const app = express();
app.use(cors());
app.use(express.json());

// Serve the built React frontend in production
if (process.env.NODE_ENV !== 'development') {
  app.use(express.static(distPath));
}

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
  },
});

type Song = {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: string;
  cover: string;
  theme: string;
  audioUrl?: string;
};

type QueueItem = Song & {
  votes: number;
  suggestedBy: string;
  requestedAt: string;
};

type ChatMessage = {
  id: string;
  user: string;
  message: string;
  createdAt: string;
  emoji?: string;
};

type User = {
  id: string;
  name: string;
  isHost: boolean;
};

type RoomMood = 'Party' | 'Chill' | 'Kuthu' | 'Fresh';

type RoomState = {
  id: string;
  name: string;
  mood: RoomMood;
  isPrivate: boolean;
  maxUsers: number;
  hostId: string | null;
  users: User[];
  queue: QueueItem[];
  history: QueueItem[];
  nowPlaying: QueueItem | null;
  playState: 'playing' | 'paused';
  position: number;
  chat: ChatMessage[];
  reactions: Record<string, number>;
  createdAt: string;
};

type Invite = {
  email: string;
  invitedAt: string;
};

const songs: Song[] = [
  {
    id: 1,
    title: 'Vaathi Coming',
    artist: 'Anirudh Ravichander',
    album: 'Vathi',
    duration: '2:48',
    cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=500&q=80',
    theme: 'Party',
    audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
  },
  {
    id: 2,
    title: 'Arabic Kuthu',
    artist: 'Anirudh Ravichander',
    album: 'Beast',
    duration: '3:05',
    cover: 'https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=500&q=80',
    theme: 'Kuthu',
    audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
  },
  {
    id: 3,
    title: 'Oo Antava',
    artist: 'Indravathi Chauhan',
    album: 'Pushpa',
    duration: '2:50',
    cover: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=500&q=80',
    theme: 'Chill',
    audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3',
  },
  {
    id: 4,
    title: 'Ranjithame',
    artist: 'Anirudh Ravichander',
    album: 'Varisu',
    duration: '3:16',
    cover: 'https://images.unsplash.com/photo-1491960693564-5965beba633f?auto=format&fit=crop&w=500&q=80',
    theme: 'Fresh',
    audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3',
  },
  {
    id: 5,
    title: 'Golden Hour',
    artist: 'Lishen Beats',
    album: 'Night Vibes',
    duration: '3:48',
    cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=500&q=80',
    theme: 'Chill',
    audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3',
  },
  {
    id: 6,
    title: 'Retro Pulse',
    artist: 'Lishen Groove',
    album: 'Neon Nights',
    duration: '4:18',
    cover: 'https://images.unsplash.com/photo-1511376777868-611b54f68947?auto=format&fit=crop&w=500&q=80',
    theme: 'Party',
    audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3',
  },
];

const invites: Invite[] = [];
const rooms: Record<string, RoomState> = {};

const randomId = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const now = () => new Date().toISOString();

const roomSummary = (room: RoomState) => ({
  id: room.id,
  name: room.name,
  mood: room.mood,
  isPrivate: room.isPrivate,
  userCount: room.users.length,
  nowPlaying: room.nowPlaying,
  playState: room.playState,
  createdAt: room.createdAt,
});

const createRoom = (name: string, mood: RoomMood, isPrivate = false): RoomState => {
  const id = randomId();
  const room: RoomState = {
    id,
    name,
    mood,
    isPrivate,
    maxUsers: isPrivate ? 2 : 12,
    hostId: null,
    users: [],
    queue: [],
    history: [],
    nowPlaying: null,
    playState: 'paused',
    position: 0,
    chat: [],
    reactions: {},
    createdAt: now(),
  };
  rooms[id] = room;
  return room;
};

const getRoom = (roomId: string) => rooms[roomId] ?? null;

const broadcastRoom = (room: RoomState) => {
  io.to(room.id).emit('room-state', room);
};

const fetchSongDetails = async (songId: string | number) => {
  const id = String(songId).trim();
  if (!id) return null;

  try {
    const response = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}`);
    if (!response.ok) return null;

    const data = await response.json();
    const item = data?.results?.[0];
    if (!item) return null;

    return {
      audioUrl: item.previewUrl ?? null,
      title: item.trackName ?? null,
      artist: item.artistName ?? null,
      album: item.collectionName ?? null,
      cover: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '500x500bb') : null,
    };
  } catch {
    return null;
  }
};

const ensureSongAudioUrl = async <T extends Song>(song: T) => {
  if (song.audioUrl) return song;
  const details = await fetchSongDetails(song.id);
  if (!details?.audioUrl) return song;
  return { ...song, audioUrl: details.audioUrl } as T;
};

const addChat = (room: RoomState, user: string, message: string, emoji?: string) => {
  const chat: ChatMessage = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    user,
    message,
    emoji,
    createdAt: now(),
  };
  room.chat.push(chat);
  room.chat = room.chat.slice(-60);
  return chat;
};

const playNext = (room: RoomState) => {
  if (room.queue.length === 0) {
    room.playState = 'paused';
    room.nowPlaying = null;
    room.position = 0;
    return;
  }

  const next = room.queue.shift()!;
  if (room.nowPlaying) {
    room.history.unshift(room.nowPlaying);
    room.history = room.history.slice(0, 20);
  }
  room.nowPlaying = next;
  room.position = 0;
  room.playState = 'playing';
};

app.get('/api/songs', async (req, res) => {
  try {
    const apiUrl = `https://itunes.apple.com/search?term=tamil+anirudh+vijay&limit=25&media=music`;
    const response = await fetch(apiUrl);
    if (!response.ok) {
      return res.json(songs);
    }

    const data = await response.json();
    const items = data?.results ?? [];
    const results: Song[] = items.map((item: any) => {
      const millis = item.trackTimeMillis || 0;
      const minutes = Math.floor(millis / 60000);
      const seconds = Math.floor((millis % 60000) / 1000);
      
      return {
        id: item.trackId ?? Math.floor(Math.random() * 1000000),
        title: item.trackName ?? 'Unknown title',
        artist: item.artistName ?? 'Unknown artist',
        album: item.collectionName ?? 'Unknown album',
        duration: `${minutes}:${seconds.toString().padStart(2, '0')}`,
        cover: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '500x500bb') : '',
        theme: 'Party',
        audioUrl: item.previewUrl ?? undefined,
      };
    });

    const validSongs = results.filter((song) => song.audioUrl);
    res.json(validSongs.length > 0 ? validSongs : songs);
  } catch (error) {
    res.json(songs);
  }
});

app.get('/api/invites', (req, res) => {
  res.json(invites);
});

app.post('/api/invite', (req, res) => {
  const { email } = req.body as { email?: string };
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return res.status(400).json({ message: 'Please provide a valid email address.' });
  }

  const exists = invites.some((invite) => invite.email.toLowerCase() === email.toLowerCase());
  if (exists) {
    return res.status(409).json({ message: 'This email is already invited.' });
  }

  invites.push({ email, invitedAt: now() });
  res.status(201).json(invites);
});

app.post('/api/rooms', (req, res) => {
  const { name, mood, isPrivate } = req.body as { name?: string; mood?: string; isPrivate?: boolean };
  if (!name || typeof name !== 'string') {
    return res.status(400).json({ message: 'Room name is required.' });
  }

  const roomMood = ['Party', 'Chill', 'Kuthu', 'Fresh'].includes(mood || '') ? (mood as RoomMood) : 'Fresh';
  const room = createRoom(name, roomMood, Boolean(isPrivate));
  res.status(201).json(roomSummary(room));
});

app.get('/api/rooms', (req, res) => {
  const mood = String(req.query.mood || '').trim();
  const allRooms = Object.values(rooms).map(roomSummary);
  const filtered = mood ? allRooms.filter((room) => room.mood === mood) : allRooms;
  res.json(filtered);
});

app.get('/api/rooms/:roomId', (req, res) => {
  const room = getRoom(req.params.roomId);
  if (!room) {
    return res.status(404).json({ message: 'Room not found.' });
  }
  res.json(room);
});

io.on('connection', (socket) => {
  socket.on('join-room', (event) => {
    const { roomId, userName } = event as { roomId: string; userName: string };
    const room = getRoom(roomId);
    if (!room) {
      socket.emit('error-message', 'Room not found.');
      return;
    }

    if (room.isPrivate && room.users.length >= room.maxUsers) {
      socket.emit('error-message', 'This private room is full.');
      return;
    }

    const sanitizedName = typeof userName === 'string' && userName.trim() ? userName.trim() : 'Guest';
    let isHost = room.hostId === null;
    const user: User = {
      id: socket.id,
      name: sanitizedName,
      isHost,
    };

    if (room.hostId === null) {
      room.hostId = socket.id;
    }

    room.users = [...room.users.filter((existing) => existing.id !== socket.id), user];
    socket.join(room.id);
    addChat(room, 'System', `${user.name} joined the room.`);
    broadcastRoom(room);
  });

  socket.on('leave-room', (event) => {
    const { roomId } = event as { roomId: string };
    const room = getRoom(roomId);
    if (!room) return;
    room.users = room.users.filter((user) => user.id !== socket.id);
    if (room.hostId === socket.id) {
      const nextHost = room.users[0];
      room.hostId = nextHost?.id ?? null;
      room.users = room.users.map((user) => ({ ...user, isHost: user.id === nextHost?.id }));
    }
    addChat(room, 'System', 'A listener left the room.');
    broadcastRoom(room);
  });

  socket.on('chat-message', (payload) => {
    const { roomId, message } = payload as { roomId: string; message: string };
    const room = getRoom(roomId);
    if (!room) return;
    const user = room.users.find((user) => user.id === socket.id);
    if (!user) return;
    addChat(room, user.name, message);
    broadcastRoom(room);
  });

  socket.on('reaction', (payload) => {
    const { roomId, emoji } = payload as { roomId: string; emoji: string };
    const room = getRoom(roomId);
    if (!room) return;
    const user = room.users.find((user) => user.id === socket.id);
    if (!user) return;
    room.reactions[emoji] = (room.reactions[emoji] || 0) + 1;
    addChat(room, user.name, '', emoji);
    broadcastRoom(room);
  });

  socket.on('queue-add', async (payload) => {
    const { roomId, song } = payload as { roomId: string; song: Song };
    const room = getRoom(roomId);
    if (!room) return;
    const user = room.users.find((user) => user.id === socket.id);
    if (!user) return;
    const itemData: Song = await ensureSongAudioUrl(song);
    const item: QueueItem = {
      ...itemData,
      votes: 1,
      suggestedBy: user.name,
      requestedAt: now(),
    };
    room.queue.push(item);
    room.queue.sort((a, b) => b.votes - a.votes || a.requestedAt.localeCompare(b.requestedAt));
    addChat(room, 'System', `${user.name} suggested ${song.title}.`);
    broadcastRoom(room);
  });

  socket.on('vote-song', (payload) => {
    const { roomId, songId } = payload as { roomId: string; songId: number | string };
    const room = getRoom(roomId);
    if (!room) return;
    const song = room.queue.find((item) => item.id === songId);
    const user = room.users.find((user) => user.id === socket.id);
    if (!song || !user) return;
    song.votes += 1;
    room.queue.sort((a, b) => b.votes - a.votes || a.requestedAt.localeCompare(b.requestedAt));
    addChat(room, 'System', `${user.name} voted for ${song.title}.`);
    broadcastRoom(room);
  });

  socket.on('playback-action', (payload) => {
    const { roomId, action, position } = payload as {
      roomId: string;
      action: 'play' | 'pause' | 'skip';
      position?: number;
    };
    const room = getRoom(roomId);
    if (!room) return;
    const user = room.users.find((user) => user.id === socket.id);
    if (!user) return;

    if (action === 'play') {
      room.playState = 'playing';
      room.position = typeof position === 'number' ? position : room.position;
      addChat(room, 'System', `${user.name} pressed play.`);
    }

    if (action === 'pause') {
      room.playState = 'paused';
      room.position = typeof position === 'number' ? position : room.position;
      addChat(room, 'System', `${user.name} paused playback.`);
    }

    if (action === 'skip') {
      playNext(room);
      addChat(room, 'System', `${user.name} skipped to the next track.`);
    }

    broadcastRoom(room);
  });

  socket.on('disconnect', () => {
    const room = Object.values(rooms).find((roomState) =>
      roomState.users.some((user) => user.id === socket.id),
    );
    if (!room) return;

    room.users = room.users.filter((user) => user.id !== socket.id);
    if (room.hostId === socket.id) {
      const nextHost = room.users[0];
      room.hostId = nextHost?.id ?? null;
      room.users = room.users.map((current) => ({ ...current, isHost: current.id === nextHost?.id }));
      if (nextHost) {
        addChat(room, 'System', `${nextHost.name} is now the host.`);
      }
    }
    addChat(room, 'System', 'A listener left the room.');
    broadcastRoom(room);
  });
});

app.get('/api/song/:songId', async (req, res) => {
  const songId = String(req.params.songId || '').trim();
  if (!songId) {
    return res.status(400).json({ message: 'Valid song ID required.' });
  }

  const details = await fetchSongDetails(songId);
  if (!details?.audioUrl) {
    return res.status(502).json({ message: 'Unable to resolve song stream URL.' });
  }

  res.json({ audioUrl: details.audioUrl });
});

app.get('/api/search', async (req, res) => {
  const query = String(req.query.q || '').trim();
  if (!query) {
    return res.status(400).json({ message: 'Search query required.' });
  }

  try {
    const apiUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&limit=30&media=music`;
    const response = await fetch(apiUrl);
    if (!response.ok) {
      return res.status(response.status).json({ message: 'Search service unavailable.' });
    }

    const data = await response.json();
    const items = data?.results ?? [];
    const results: Song[] = items.map((item: any) => {
      const millis = item.trackTimeMillis || 0;
      const minutes = Math.floor(millis / 60000);
      const seconds = Math.floor((millis % 60000) / 1000);
      
      return {
        id: item.trackId ?? Math.floor(Math.random() * 1000000),
        title: item.trackName ?? 'Unknown title',
        artist: item.artistName ?? 'Unknown artist',
        album: item.collectionName ?? 'Unknown album',
        duration: `${minutes}:${seconds.toString().padStart(2, '0')}`,
        cover: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '500x500bb') : '',
        theme: 'Party',
        audioUrl: item.previewUrl ?? undefined,
      };
    });

    res.json(results.filter((song) => song.audioUrl));
  } catch (error) {
    res.status(502).json({ message: 'Search proxy failed.' });
  }
});

// Catch-all: serve React app for any non-API route (client-side routing)
if (process.env.NODE_ENV !== 'development') {
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const port = Number(process.env.PORT ?? 5174);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Server running at http://0.0.0.0:${port}`);
});
