// What is playing on this Mac, whatever plays it, and play / pause / next for it. No permission is needed for it.
//
//   osascript -l JavaScript darwin-media.js watch           one line of JSON every second, until nobody reads it any more
//   osascript -l JavaScript darwin-media.js send <number>   0 play, 1 pause, 2 play or pause, 4 next, 5 previous
//   osascript -l JavaScript darwin-media.js seek <seconds>
//
// Since macOS 15.4 the system tells only its own programs what is playing: osascript is one, LumaDock is not. Before
// that the classes used here may be missing: "unsupported", and LumaDock asks its own helper instead.
/* global $, ObjC, delay */
/* exported run */
function run(argv) {
  ObjC.import('Foundation');
  $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/MediaRemote.framework/').load;
  const out = $.NSFileHandle.fileHandleWithStandardOutput;
  const say = value => out.writeData($(JSON.stringify(value) + '\n').dataUsingEncoding(4)); // 4: UTF-8
  const there = ref => ref !== undefined && ref !== null && !(typeof ref.isNil === 'function' && ref.isNil());

  if (argv[0] === 'send' || argv[0] === 'seek') {
    try {
      if (argv[0] === 'seek') {
        ObjC.bindFunction('MRMediaRemoteSetElapsedTime', ['void', ['double']]);
        $.MRMediaRemoteSetElapsedTime(Number(argv[1]) || 0);
      } else {
        const Controller = $.NSClassFromString('MRNowPlayingController');
        if (!there(Controller)) return '{"ok":false}';
        Controller.localRouteController.sendCommandOptionsCompletion(Number(argv[1]) || 0, $.NSDictionary.alloc.init, null);
      }
      delay(0.3); // it is sent while this waits
      return '{"ok":true}';
    } catch (error) { return '{"ok":false}'; }
  }

  const Request = $.NSClassFromString('MRNowPlayingRequest');
  if (!there(Request)) return '{"unsupported":true}';

  function read() {
    const item = Request.localNowPlayingItem;
    if (!there(item)) return { active: false };
    const info = item.nowPlayingInfo;
    if (!there(info)) return { active: false };
    const get = name => { const v = info.valueForKey('kMRMediaRemoteNowPlayingInfo' + name); return there(v) ? v : null; };
    const text = name => { const v = get(name); return v ? String(v.js) : ''; };
    const number = name => { const v = get(name); return v ? Number(v.js) || 0 : 0; };
    const title = text('Title');
    if (!title) return { active: false };
    const rate = number('PlaybackRate'), stamp = get('Timestamp');
    let position = number('ElapsedTime');
    if (stamp && rate > 0) position += Math.max(0, Date.now() / 1000 - Number(stamp.timeIntervalSince1970)) * rate; // that was then
    let id = '', name = '';
    try {
      const client = Request.localNowPlayingPlayerPath.client;
      if (there(client.bundleIdentifier)) id = String(client.bundleIdentifier.js);
      if (there(client.displayName)) name = String(client.displayName.js);
    } catch (error) { /* it plays, whoever it is */ }
    return { active: true, title, artist: text('Artist'), album: text('Album'), rate, position, duration: number('Duration'), id, name };
  }

  // LumaDock starts it again when it ends: a script that runs for days would only grow.
  for (let i = 0; i < 3600; i++) {
    let state;
    try { state = read(); } catch (error) { state = { active: false, error: String(error) }; }
    say(state); // LumaDock is gone: this fails and ends the script
    if (argv[0] !== 'watch') return '';
    delay(1);
  }
  return '';
}
