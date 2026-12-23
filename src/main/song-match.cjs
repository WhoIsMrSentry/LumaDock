'use strict';
// Is this really the song that plays? A player like Spotify tells exact names; a video has a title someone typed
// ("Artist - Song (Official Video)") and a channel. No network in here: tests read it.

// Words around a song's name that say nothing about which song it is.
const NOISE = new Set(('official officially video videoclip clip klip klibi audio music muzik muzigi lyric lyrics lyrical sozleri sozlu sozler sarki sarkisi soz '
  + 'altyazi altyazili ceviri cevirisi turkce with hd hq uhd 4k 8k 1080p 720p 60fps visualizer visualiser remaster remastered version versiyon original orijinal full '
  + 'mv m v pv explicit clean new yeni single album stereo mono prod').split(' '));
// Words that mean another recording: other times, often another length.
const RECORDINGS = {
  live: /\b(?:live|livestream|concert|konser|konseri|canli|unplugged|sessions?|tour)\b/, acoustic: /\b(?:acoustic|akustik|piano|stripped)\b/, cover: /\bcover(?:ed)?\b/,
  remix: /\b(?:remix|mix|mashup|medley|edit|bootleg)\b/, speed: /\b(?:slowed|sped|speed|reverb|nightcore|8d)\b/, sung: /\b(?:karaoke|instrumental|enstrumantal|demo)\b/
};
const RECORDING_WORDS = /\b(?:live|livestream|concert|konser|konseri|canli|unplugged|sessions?|acoustic|akustik|stripped|cover(?:ed)?|remix|mashup|medley|bootleg|slowed|sped up|reverb|nightcore|8d|karaoke|instrumental|enstrumantal|demo)\b/g;

/** "Şebnem Ferah – Yağmurlar!" → "sebnem ferah yagmurlar" */
const fold = text => String(text || '').replace(/[Iİı]/g, 'i').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const withoutGuests = text => String(text || '').replace(/\s*[([]\s*(?:feat|ft|featuring|with)\b\.?[^)\]]*[)\]]/gi, '').replace(/\s+(?:feat|ft|featuring)\b\.?\s.*?(?=\s[-–—|]\s|[([]|$)/gi, '');
const withoutBrackets = text => String(text || '').replace(/\s*[([{【「][^)\]}】」]*[)\]}】」]/g, ' ');
const PARTS = /\s+[-–—|•~]+\s+|\s*[|•]\s*|:\s+|\s*["“”]\s*/;
/** Only the words of the name itself. */
const core = text => fold(withoutGuests(text)).replace(RECORDING_WORDS, ' ').split(' ').filter(w => w && !NOISE.has(w) && !/^(?:19|20)\d\d$/.test(w)).join(' ');
const channelName = name => String(name || '').replace(/\s*[-–]\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s+(?:official|resmi|music|müzik|tv|channel)$/i, '').trim();
const has = (text, words) => Boolean(words) && ` ${text} `.includes(` ${words} `);
const tight = text => text.replaceAll(' ', '');

const recording = title => { const text = fold(title); return Object.keys(RECORDINGS).filter(kind => RECORDINGS[kind].test(text)).join(); };

/** song: { title, artist } as a lyrics or music service names it. playing: { title, artist, video }. */
function sameSong(song, playing) {
  const artists = String(song.artist || '').split(/\s*(?:,|&|;|\/| x | feat\.? | ft\.? | and | ve )\s*/i).map(fold).filter(Boolean);
  const title = fold(playing.title), by = fold(channelName(playing.artist));
  const named = artists.find(a => has(by, a) || tight(a) === tight(by) || (playing.video && has(title, a)));
  if (!named && !has(by, fold(song.artist))) return false;
  const strip = text => { let t = text; for (const a of [named, by]) if (a && t !== a) { if (t.startsWith(a + ' ')) t = t.slice(a.length + 1); else if (t.endsWith(' ' + a)) t = t.slice(0, -a.length - 1); } return t; };
  const name = strip(core(song.title)) || strip(fold(song.title)); if (!name) return false;
  const both = x => [core(x), fold(x)].filter(Boolean), bare = withoutBrackets(playing.title);
  // "Artist Song" only as the whole title: in "Elden Ring - Gameplay" there is no singer called Elden.
  return [playing.title, bare].flatMap(both).some(x => tight(strip(x)) === tight(name)) || bare.split(PARTS).flatMap(both).some(x => tight(x) === tight(name));
}

/** The same recording? Then its times fit. A video may be longer than the song: 3 seconds, not more. */
function sameRecording(song, playing) {
  if (recording(song.title) !== recording(playing.title)) return false;
  if (!playing.seconds || !song.seconds) return !playing.video;
  return Math.abs(song.seconds - playing.seconds) <= (playing.video ? 3 : 10);
}

const asSong = x => ({ title: x.trackName || x.name, artist: x.artistName, seconds: Number(x.duration) || 0 });
/** From what LRCLIB found: { timed } when the times fit, else { text } when at least the song is right. sure: LRCLIB already compared the names. */
function pickLyrics(found, playing, sure = false) {
  const right = (Array.isArray(found) ? found : [found]).filter(x => x && (sure || sameSong(asSong(x), playing)));
  const far = x => Math.abs((Number(x.duration) || 0) - (playing.seconds || Number(x.duration) || 0));
  right.sort((a, b) => far(a) - far(b));
  return { timed: right.find(x => x.syncedLyrics && sameRecording(asSong(x), playing)) || null, text: right.find(x => x.plainLyrics || x.syncedLyrics) || null };
}

/** What to ask for when a video plays: "A - B" is mostly artist and song, sometimes the other way round. */
function guesses(title, channel) {
  const tidy = text => withoutBrackets(withoutGuests(text)).replace(/#\S+/g, ' ').replace(/\s+/g, ' ').trim(), by = channelName(channel);
  const parts = tidy(title).split(PARTS).map(x => x.trim()).filter(x => core(x)), list = [];
  if (parts.length > 1) list.push({ title: parts[1], artist: parts[0] }, { title: parts[0], artist: parts[1] });
  list.push({ title: parts[0] || tidy(title) || String(title || '').trim(), artist: by });
  return list.filter((x, i) => x.title && list.findIndex(y => y.title === x.title && y.artist === x.artist) === i);
}

module.exports = { fold, sameSong, sameRecording, pickLyrics, guesses, channelName };
