/// <reference types="vite/client" />
import { useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';

type Song = {
  id: number | string;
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
  emoji?: string;
  createdAt: string;
};

type RoomSummary = {
  id: string;
  name: string;
  mood: string;
  userCount: number;
  isPrivate?: boolean;
  nowPlaying: Song | null;
  playState: 'playing' | 'paused';
  createdAt: string;
};

type User = {
  id: string;
  name: string;
  isHost: boolean;
};

type RoomState = {
  id: string;
  name: string;
  mood: string;
  isPrivate: boolean;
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

const moods = ['Party', 'Chill', 'Kuthu', 'Fresh'] as const;
// In dev: Vite proxies /api and /socket.io to localhost:5174
// In prod: the Express server serves the frontend AND handles /api + sockets on the same origin
const apiBase = '';
const socketUrl = '';


function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [username, setUsername] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [roomName, setRoomName] = useState('Tamil Party Room');
  const [selectedMood, setSelectedMood] = useState<(typeof moods)[number]>('Party');
  const [privateRoom, setPrivateRoom] = useState(false);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [joined, setJoined] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [songs, setSongs] = useState<Song[]>([]);
  const [activeSongId, setActiveSongId] = useState<number | string | null>(null);
  const [chatText, setChatText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'home' | 'search' | 'library'>('home');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeSong = useMemo(
    () => songs.find((song) => song.id === activeSongId) ?? songs[0] ?? null,
    [songs, activeSongId],
  );
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    const initialRoom = new URLSearchParams(window.location.search).get('room');
    if (initialRoom) {
      setRoomCode(initialRoom);
    }

    const fetchRooms = async () => {
      try {
        const response = await fetch(`${apiBase}/api/rooms?mood=${encodeURIComponent(selectedMood)}`);
        const data: RoomSummary[] = await response.json();
        setRooms(data);
      } catch {
        setError('Unable to load active rooms.');
      }
    };

    fetchRooms();
  }, [selectedMood]);

  useEffect(() => {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audioRef.current = audio;

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);

    return () => {
      audio.pause();
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
    };
  }, []);

  useEffect(() => {
    const fetchLibrary = async () => {
      try {
        const apiUrl = `https://itunes.apple.com/search?term=tamil+anirudh+vijay&limit=25&media=music`;
        const response = await fetch(apiUrl);
        if (!response.ok) throw new Error('API failed');

        const data = await response.json();
        const items = data?.results ?? [];
        const results = items.map((item: any) => {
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
        }).filter((song: Song) => song.audioUrl);

        if (results.length > 0) {
          setSongs(results);
          setActiveSongId(results[0].id);
        } else {
          throw new Error('No songs found');
        }
      } catch {
        setError('Cannot load library songs.');
      }
    };

    fetchLibrary();
  }, []);

  useEffect(() => {
    if (joined) return;
    const audio = audioRef.current;
    if (!audio || !activeSong?.audioUrl) return;

    if (audio.src !== activeSong.audioUrl) {
      audio.src = activeSong.audioUrl;
      audio.load();
    }

    if (isPlaying) {
      audio.play().catch(() => {});
    }
  }, [activeSong, isPlaying, joined]);

  useEffect(() => {
    if (!socket) return;

    const handleRoomState = (state: RoomState) => {
      setRoomState(state);
      setJoined(true);
    };

    socket.on('room-state', handleRoomState);
    socket.on('error-message', setError);
    socket.on('disconnect', () => {
      setJoined(false);
      setRoomState(null);
      setSocket(null);
    });

    return () => {
      socket.off('room-state', handleRoomState);
      socket.off('error-message', setError);
    };
  }, [socket]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !roomState) return;

    if (roomState.nowPlaying?.audioUrl && audio.src !== roomState.nowPlaying.audioUrl) {
      audio.src = roomState.nowPlaying.audioUrl;
      audio.load();
    }

    if (!roomState.nowPlaying) {
      audio.pause();
      return;
    }

    const positionDiff = Math.abs(audio.currentTime - roomState.position);
    if (positionDiff > 0.8) {
      audio.currentTime = roomState.position;
    }

    if (roomState.playState === 'playing') {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [roomState]);

  const fetchTrackStream = async (songId: number | string) => {
    const response = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(String(songId))}`);
    if (!response.ok) throw new Error('Unable to resolve stream URL.');
    const data = await response.json();
    const item = data?.results?.[0];
    if (!item?.previewUrl) throw new Error('No preview URL available.');
    return item.previewUrl as string;
  };

  const updateSongAudioUrl = (songId: number | string, audioUrl: string) => {
    setSongs((current) =>
      current.map((song) => (song.id === songId ? { ...song, audioUrl } : song)),
    );
  };

  const playLocalSong = async (song: Song) => {
    try {
      const url = song.audioUrl ?? (await fetchTrackStream(song.id));
      updateSongAudioUrl(song.id, url);
      setActiveSongId(song.id);
      setIsPlaying(true);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const suggestSong = async (song: Song) => {
    if (!roomState || !socket) return;

    let songToAdd = song;
    try {
      const url = song.audioUrl ?? (await fetchTrackStream(song.id));
      updateSongAudioUrl(song.id, url);
      songToAdd = { ...song, audioUrl: url };
    } catch {
      // still allow queue suggestion without stream, backend will try to resolve it
    }

    socket.emit('queue-add', { roomId: roomState.id, song: songToAdd });
  };

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio || !activeSong?.audioUrl) return;

    if (audio.paused) {
      audio.play().catch(() => {});
      setIsPlaying(true);
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const skipLocalTrack = () => {
    if (joined || songs.length === 0) return;
    const currentIndex = songs.findIndex((song) => song.id === activeSong?.id);
    const nextSong = songs[(currentIndex + 1) % songs.length];
    if (nextSong) {
      playLocalSong(nextSong);
    }
  };

  const refreshRooms = async () => {
    try {
      const response = await fetch(`${apiBase}/api/rooms?mood=${encodeURIComponent(selectedMood)}`);
      const data: RoomSummary[] = await response.json();
      setRooms(data);
    } catch {
      setError('Unable to refresh rooms.');
    }
  };

  const createRoom = async () => {
    if (!roomName.trim() || !username.trim()) {
      setError('Enter your name and a room name.');
      return;
    }

    try {
      const response = await fetch(`${apiBase}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: roomName,
          mood: selectedMood,
          isPrivate: privateRoom,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.message ?? 'Room creation failed.');
        return;
      }
      joinRoom(data.id);
    } catch {
      setError('Unable to create room.');
    }
  };

  const joinRoom = (roomId: string) => {
    if (!username.trim() || !roomId.trim()) {
      setError('Enter your name and a room code.');
      return;
    }

    const socketClient = io(socketUrl, { autoConnect: false });
    socketClient.connect();
    socketClient.emit('join-room', { roomId: roomId.trim(), userName: username.trim() });
    setSocket(socketClient);
    setRoomCode(roomId.trim());
    setError(null);
  };

  const searchSongs = async () => {
    const query = searchTerm.trim();
    if (!query) return;

    setSearching(true);
    setError(null);

    try {
      const response = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&limit=30&media=music`);
      if (!response.ok) throw new Error('Search failed');

      const data = await response.json();
      const results: Song[] = (data?.results ?? []).map((item: any) => {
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
      }).filter((song: Song) => song.audioUrl);

      setSongs(results);
      setActiveSongId(results[0]?.id ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSearching(false);
    }
  };

  const sendChat = () => {
    if (!chatText.trim() || !roomState || !socket) return;
    socket.emit('chat-message', { roomId: roomState.id, message: chatText.trim() });
    setChatText('');
  };

  const submitReaction = (emoji: string) => {
    if (!roomState || !socket) return;
    socket.emit('reaction', { roomId: roomState.id, emoji });
  };

  const voteSong = (songId: number | string) => {
    if (!roomState || !socket) return;
    socket.emit('vote-song', { roomId: roomState.id, songId });
  };

  const sendPlayback = (action: 'play' | 'pause' | 'skip') => {
    if (!roomState || !socket) return;
    socket.emit('playback-action', {
      roomId: roomState.id,
      action,
      position: audioRef.current?.currentTime,
    });
  };

  const roomUrl = roomState ? `${window.location.origin}?room=${roomState.id}` : '';
  const whatsappLink = roomState
    ? `https://wa.me/?text=${encodeURIComponent(`Join my Tamil listening room on Listen Together: ${roomUrl}`)}`
    : '';
  const gmailLink = roomState
    ? `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent('Join my listening room on Listen Together')}&body=${encodeURIComponent(`Let's listen to songs together! Join my room here: ${roomUrl}`)}`
    : '';

  return (
    <div className="app-shell" data-tab={mobileTab}>
      <div className="app-layout">
        <aside className="sidebar">
          <div className="brand-logo">
            <div className="brand-mark">LT</div>
            <div>
              <p>Listen</p>
              <strong>Together</strong>
            </div>
          </div>

          {!joined ? (
            <div>
              <div className="section-subheader" style={{ marginBottom: '16px' }}>
                <span>Room launcher</span>
                <p>Create or join a room instantly.</p>
              </div>
              <div className="sidebar-form">
                <input
                  type="text"
                  placeholder="Your name"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
                <input
                  type="text"
                  placeholder="Room name"
                  value={roomName}
                  onChange={(event) => setRoomName(event.target.value)}
                />
                <div style={{ display: 'grid', gap: '10px' }}>
                  {moods.map((mood) => (
                    <button
                      key={mood}
                      className={`nav-link ${selectedMood === mood ? 'active' : ''}`}
                      onClick={() => setSelectedMood(mood)}
                      type="button"
                    >
                      {mood}
                    </button>
                  ))}
                </div>
                <label className="room-option">
                  <input
                    type="checkbox"
                    checked={privateRoom}
                    onChange={(event) => setPrivateRoom(event.target.checked)}
                  />
                  Only one friend can join
                </label>
                <button className="primary-button" onClick={createRoom}>
                  Create room
                </button>
                <hr style={{ borderColor: 'rgba(255,255,255,0.08)' }} />
                <input
                  type="text"
                  placeholder="Room code"
                  value={roomCode}
                  onChange={(event) => setRoomCode(event.target.value)}
                />
                <button className="secondary-button" onClick={() => joinRoom(roomCode)}>
                  Join room
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div className="section-subheader" style={{ marginBottom: '16px' }}>
                <span>Room info</span>
                <p>Share this link and bring your friends in.</p>
              </div>
              <div className="playlist-card">
                <span>Room code</span>
                <strong>{roomState?.id}</strong>
                <p style={{ color: 'var(--muted)', marginTop: '8px' }}>{roomState?.name}</p>
                {roomState?.isPrivate ? (
                  <p style={{ color: 'var(--accent)', marginTop: '8px' }}>
                    Private room: only one friend can join.
                  </p>
                ) : null}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '16px' }}>
                <a className="nav-link" href={whatsappLink} target="_blank" rel="noreferrer">
                  Share on WhatsApp
                </a>
                <a className="nav-link" href={gmailLink} target="_blank" rel="noreferrer">
                  Invite via Google (Gmail)
                </a>
                <button
                  className="secondary-button"
                  onClick={() => {
                    navigator.clipboard.writeText(roomUrl);
                  }}
                  style={{ marginTop: '8px' }}
                >
                  Copy room link
                </button>
              </div>
            </div>
          )}

          <div className="sidebar-bottom">
            <div className="playlist-card">
              <span>Live rooms</span>
              <strong>{rooms.length} open rooms</strong>
            </div>
            <button className="secondary-button" onClick={refreshRooms}>
              Refresh rooms
            </button>
          </div>
        </aside>

        <div className="main-content">
          <header className="top-bar">
            <div>
              <p className="eyebrow">Tamil Listen Together</p>
              <h1>{joined ? `Room: ${roomState?.name}` : 'Create your shared listening room'}</h1>
            </div>
            <div className="search-group">
              <input
                type="search"
                placeholder="Search Tamil song name"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && searchSongs()}
              />
              <button className="primary-button" onClick={searchSongs}>
                {searching ? 'Searching…' : 'Search'}
              </button>
            </div>
          </header>

          {joined && roomState ? (
            <main className="content-grid">
              <section className="now-playing-panel glass-card">
                <div className="now-playing-header">
                  <span>Now Playing</span>
                  <strong>{roomState.nowPlaying?.title ?? 'Waiting for a song...'}</strong>
                </div>

                {roomState.nowPlaying ? (
                  <>
                    <div className="track-card">
                      <img src={roomState.nowPlaying.cover} alt={roomState.nowPlaying.title} />
                      <div>
                        <p className="track-title">{roomState.nowPlaying.title}</p>
                        <p className="track-subtitle">{roomState.nowPlaying.artist}</p>
                        <p className="song-meta">Suggested by {roomState.nowPlaying.suggestedBy}</p>
                      </div>
                    </div>

                    <div className="track-meta">
                      <div>
                        <span>Album</span>
                        <p>{roomState.nowPlaying.album}</p>
                      </div>
                      <div>
                        <span>Duration</span>
                        <p>{roomState.nowPlaying.duration}</p>
                      </div>
                      <div>
                        <span>Play state</span>
                        <p>{roomState.playState}</p>
                      </div>
                    </div>

                    <div className="player-controls">
                      <button className="control-button" onClick={() => sendPlayback('pause')}>
                        ⏸
                      </button>
                      <button className="control-button primary" onClick={() => sendPlayback('play')}>
                        ▶
                      </button>
                      <button className="control-button" onClick={() => sendPlayback('skip')}>
                        ⏭
                      </button>
                    </div>

                    <div className="listeners-panel">
                      <div className="section-subheader">
                        <span>Reaction bar</span>
                        <p>Drop a reaction while your friends listen.</p>
                      </div>
                      <div style={{ display: 'flex', gap: '12px' }}>
                        {['🔥', '❤️', '🎧', '🎉'].map((emoji) => (
                          <button
                            key={emoji}
                            className="secondary-button"
                            onClick={() => submitReaction(emoji)}
                          >
                            {emoji} {roomState.reactions[emoji] ?? 0}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ padding: '24px', color: 'var(--muted)' }}>
                    Waiting for the first queued song to play.
                  </div>
                )}

                <div className="section-header" style={{ marginTop: '20px' }}>
                  <div>
                    <span>Room chat</span>
                    <h2>Live chat with listeners</h2>
                  </div>
                </div>
                <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'grid', gap: '10px' }}>
                  {roomState.chat.map((item) => (
                    <div key={item.id} className="listener-row" style={{ padding: '14px' }}>
                      <strong>{item.user}</strong>
                      <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>
                        {item.emoji ? item.emoji : item.message}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="invite-form">
                  <input
                    type="text"
                    placeholder="Say something..."
                    value={chatText}
                    onChange={(event) => setChatText(event.target.value)}
                    onKeyDown={(event) => event.key === 'Enter' && sendChat()}
                  />
                  <button className="primary-button small" onClick={sendChat}>
                    Send
                  </button>
                </div>
              </section>

              <section className="library-panel glass-card">
                <div className="section-header">
                  <div>
                    <span>Room details</span>
                    <h2>{roomState.mood} vibes · {roomState.users.length} live listeners</h2>
                  </div>
                </div>

                <div className="song-list">
                  {roomState.users.map((user) => (
                    <div key={user.id} className="song-row">
                      <div className="song-info">
                        <span>{user.name}</span>
                        <small>{user.isHost ? 'Host' : 'Listener'}</small>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="section-header" style={{ marginTop: '20px' }}>
                  <div>
                    <span>Queue</span>
                    <h2>Next up by vote</h2>
                  </div>
                </div>

                <div className="song-list">
                  {roomState.queue.map((item) => (
                    <div key={item.id} className="song-row">
                      <div className="song-wrapper">
                        {item.cover && <img src={item.cover} alt={item.title} className="song-img" />}
                        <div className="song-info">
                          <span>{item.title}</span>
                          <small>{item.artist} • {item.votes} votes</small>
                        </div>
                      </div>
                      <button className="secondary-button small" onClick={() => voteSong(item.id)}>
                        Vote
                      </button>
                    </div>
                  ))}
                </div>

                <div className="section-header" style={{ marginTop: '20px' }}>
                  <div>
                    <span>History</span>
                    <h2>Recently played</h2>
                  </div>
                </div>
                <div className="song-list">
                  {roomState.history.slice(0, 6).map((item) => (
                    <div key={item.id} className="song-row">
                      <div className="song-wrapper">
                        {item.cover && <img src={item.cover} alt={item.title} className="song-img" />}
                        <div className="song-info">
                          <span>{item.title}</span>
                          <small>{item.artist}</small>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </main>
          ) : (
            <main className="content-grid">
              <section className="now-playing-panel glass-card">
                <div className="now-playing-header">
                  <span>Room discovery</span>
                  <strong>Find a vibe to join</strong>
                </div>
                {activeSong ? (
                  <>
                    <div className="track-card">
                      <img src={activeSong.cover} alt={activeSong.title} />
                      <div>
                        <p className="track-title">{activeSong.title}</p>
                        <p className="track-subtitle">{activeSong.artist}</p>
                        <p className="song-meta">{activeSong.album} · {activeSong.duration}</p>
                      </div>
                    </div>
                    <div className="player-controls">
                      <button className="control-button" onClick={togglePlayback}>
                        {isPlaying ? '⏸' : '▶'}
                      </button>
                      <button className="control-button" onClick={skipLocalTrack}>
                        ⏭
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="listener-row">Pick a song from the library to preview it.</div>
                )}

                <div className="song-list">
                  {rooms.length > 0 ? (
                    rooms.map((room) => (
                      <button
                        key={room.id}
                        className="song-row"
                        onClick={() => joinRoom(room.id)}
                      >
                        <div className="song-info">
                          <span>{room.name}</span>
                          <small>{room.mood} · {room.userCount} listeners</small>
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="listener-row">No rooms currently available.</div>
                  )}
                </div>
              </section>

              <section className="library-panel glass-card">
                <div className="section-header">
                  <div>
                    <span>Track library</span>
                    <h2>Search results and suggestions</h2>
                  </div>
                </div>
                <div className="song-list">
                  {songs.map((song) => (
                    <div
                      key={song.id}
                      className={`song-row ${song.id === activeSongId ? 'active' : ''}`}
                    >
                      <div className="song-wrapper">
                        {song.cover && <img src={song.cover} alt={song.title} className="song-img" />}
                        <div className="song-info">
                          <span>{song.title}</span>
                          <small>{song.artist}</small>
                        </div>
                      </div>
                      <div className="song-actions">
                        <button className="secondary-button small" onClick={() => playLocalSong(song)}>
                          Preview
                        </button>
                        {joined ? (
                          <button className="primary-button small" onClick={() => suggestSong(song)}>
                            Suggest
                          </button>
                        ) : (
                          <span className="song-meta">{song.duration}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </main>
          )}
        </div>
      </div>

      <nav className="mobile-nav">
        <button className={mobileTab === 'home' ? 'active' : ''} onClick={() => setMobileTab('home')}>
          <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
          <span>Home</span>
        </button>
        <button className={mobileTab === 'search' ? 'active' : ''} onClick={() => setMobileTab('search')}>
          <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <span>Search</span>
        </button>
        <button className={mobileTab === 'library' ? 'active' : ''} onClick={() => setMobileTab('library')}>
          <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>
          <span>Room</span>
        </button>
      </nav>
    </div>
  );
}

export default App;
