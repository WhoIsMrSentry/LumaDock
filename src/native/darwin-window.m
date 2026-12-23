#ifdef __APPLE__

#import <Cocoa/Cocoa.h>
#import <CoreGraphics/CoreGraphics.h>
#import <objc/runtime.h>
#include <node_api.h>
#include <stdint.h>
#include <string.h>

static const void *kLumaDockUnconstrainedKey = &kLumaDockUnconstrainedKey;
static NSMutableDictionary<NSString *, NSValue *> *gOrigImps = nil;
static __weak NSWindow *gHitWin = nil;
static NSMutableArray<NSValue *> *gHitRegions = nil;
static NSTimer *gHitTimer = nil;

// Files on their way: the island is a small target while it is closed, so it reaches further for them.
static const CGFloat kDropReachX = 70.0;
static const CGFloat kDropReachY = 46.0;
static BOOL gMouseWasDown = NO;
static BOOL gCarriesFiles = NO;
static NSInteger gDragCount = -1; // of the drag pasteboard when the button was last up

static BOOL holdsFiles(NSPasteboard *board) {
  for (NSPasteboardType type in [board types]) {
    if ([type isEqualToString:NSPasteboardTypeFileURL] ||
        [type isEqualToString:@"NSFilenamesPboardType"] ||
        [type isEqualToString:@"com.apple.pasteboard.promised-file-url"]) {
      return YES;
    }
  }
  return NO;
}

/** Is someone dragging files right now? Every drag puts something new on the drag pasteboard after the button went down. */
static BOOL carriesFiles(void) {
  BOOL down = ([NSEvent pressedMouseButtons] & 1) != 0;
  if (!down && !gMouseWasDown && gDragCount >= 0) return NO; // nothing happens: ask nobody
  NSPasteboard *board = [NSPasteboard pasteboardWithName:NSPasteboardNameDrag];
  if (!down) {
    gDragCount = board.changeCount;
    gCarriesFiles = NO;
  } else if (gDragCount >= 0 && board.changeCount != gDragCount) {
    gDragCount = board.changeCount;
    gCarriesFiles = holdsFiles(board);
  }
  gMouseWasDown = down;
  return gCarriesFiles;
}

static NSRect lumadock_constrainFrameRect(id self, SEL _cmd, NSRect frameRect, NSScreen *screen) {
  NSNumber *flag = objc_getAssociatedObject(self, kLumaDockUnconstrainedKey);
  if (flag && [flag boolValue]) {
    return frameRect;
  }
  IMP origImp = NULL;
  Class c = object_getClass(self);
  while (c && !origImp) {
    NSValue *val = gOrigImps ? gOrigImps[NSStringFromClass(c)] : nil;
    if (val) {
      origImp = (IMP)[val pointerValue];
      break;
    }
    c = class_getSuperclass(c);
  }
  if (origImp) {
    typedef NSRect (*ConstrainFn)(id, SEL, NSRect, NSScreen *);
    return ((ConstrainFn)origImp)(self, _cmd, frameRect, screen);
  }
  return frameRect;
}

static void ensureConstrainSwizzled(NSWindow *win) {
  if (!win) return;
  @synchronized([NSWindow class]) {
    if (!gOrigImps) {
      gOrigImps = [NSMutableDictionary dictionary];
    }
    Class cls = object_getClass(win);
    NSString *clsName = NSStringFromClass(cls);
    if (gOrigImps[clsName]) return;

    SEL sel = @selector(constrainFrameRect:toScreen:);
    Method m = class_getInstanceMethod(cls, sel);
    if (m) {
      IMP origImp = method_getImplementation(m);
      gOrigImps[clsName] = [NSValue valueWithPointer:(const void *)origImp];
      const char *types = method_getTypeEncoding(m);
      class_replaceMethod(cls, sel, (IMP)lumadock_constrainFrameRect, types);
    }
  }
}

static CGFloat primaryScreenHeight(void) {
  NSArray<NSScreen *> *screens = [NSScreen screens];
  if (screens.count > 0) {
    return screens[0].frame.size.height;
  }
  return [NSScreen mainScreen].frame.size.height;
}

static NSScreen *findMatchingScreen(double ex, double ey, double ew, double eh) {
  NSArray<NSScreen *> *screens = [NSScreen screens];
  if (screens.count == 0) return [NSScreen mainScreen];
  CGFloat pH = primaryScreenHeight();
  double targetCx = ex + ew * 0.5;
  double targetCy = pH - (ey + eh * 0.5);
  for (NSScreen *scr in screens) {
    NSRect f = scr.frame;
    if (NSPointInRect(NSMakePoint(targetCx, targetCy), f)) {
      return scr;
    }
  }
  for (NSScreen *scr in screens) {
    NSRect f = scr.frame;
    if (fabs(f.size.width - ew) < 2.0 && fabs(f.size.height - eh) < 2.0) {
      return scr;
    }
  }
  return screens[0];
}

static void setObjDouble(napi_env env, napi_value obj, const char *key, double val) {
  napi_value v;
  if (napi_create_double(env, val, &v) == napi_ok) {
    napi_set_named_property(env, obj, key, v);
  }
}

static void setObjBool(napi_env env, napi_value obj, const char *key, bool val) {
  napi_value v;
  if (napi_get_boolean(env, val, &v) == napi_ok) {
    napi_set_named_property(env, obj, key, v);
  }
}

static NSWindow *extractWindowFromBuffer(napi_env env, napi_value bufVal) {
  void *bufData = NULL;
  size_t bufLen = 0;
  if (napi_get_buffer_info(env, bufVal, &bufData, &bufLen) != napi_ok || !bufData || bufLen < sizeof(void *)) {
    return nil;
  }
  uintptr_t ptrVal = 0;
  memcpy(&ptrVal, bufData, sizeof(ptrVal));
  if (!ptrVal) return nil;
  id handleObj = (__bridge id)(void *)ptrVal;
  if ([handleObj isKindOfClass:[NSWindow class]]) {
    return (NSWindow *)handleObj;
  }
  if ([handleObj isKindOfClass:[NSView class]]) {
    return [(NSView *)handleObj window];
  }
  return nil;
}

static void evalHitRegionsNow(void) {
  NSWindow *win = gHitWin;
  NSArray<NSValue *> *regs = gHitRegions;
  if (!win || !regs || regs.count == 0) {
    if (gHitTimer) {
      [gHitTimer invalidate];
      gHitTimer = nil;
    }
    return;
  }
  if (![win isVisible]) return;

  NSPoint globalPt = [NSEvent mouseLocation];
  NSRect wf = [win frame];
  double lx = globalPt.x - wf.origin.x;
  double ly = (wf.origin.y + wf.size.height) - globalPt.y;
  BOOL inside = NO;
  BOOL files = carriesFiles();
  for (NSValue *val in regs) {
    NSRect region = files ? NSInsetRect([val rectValue], -kDropReachX, -kDropReachY) : [val rectValue];
    if (NSPointInRect(NSMakePoint(lx, ly), region)) {
      inside = YES;
      break;
    }
  }
  BOOL wantIgnore = !inside;
  if ([win ignoresMouseEvents] != wantIgnore) {
    [win setIgnoresMouseEvents:wantIgnore];
  }
}

static napi_value ConfigureWindow(napi_env env, napi_callback_info info) {
  size_t argc = 6;
  napi_value argv[6];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);

  napi_value result;
  napi_create_object(env, &result);
  if (argc < 5) {
    setObjBool(env, result, "ok", false);
    return result;
  }

  double ex = 0, ey = 0, ew = 860, eh = 380;
  napi_get_value_double(env, argv[1], &ex);
  napi_get_value_double(env, argv[2], &ey);
  napi_get_value_double(env, argv[3], &ew);
  napi_get_value_double(env, argv[4], &eh);

  char levelStr[32] = "notch";
  if (argc >= 6) {
    size_t strLen = 0;
    napi_get_value_string_utf8(env, argv[5], levelStr, sizeof(levelStr), &strLen);
  }

  NSWindow *win = extractWindowFromBuffer(env, argv[0]);
  if (!win) {
    setObjBool(env, result, "ok", false);
    return result;
  }

  ensureConstrainSwizzled(win);
  objc_setAssociatedObject(win, kLumaDockUnconstrainedKey, @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);

  NSWindowLevel targetLevel = (NSWindowLevel)(CGWindowLevelForKey(kCGMainMenuWindowLevelKey) + 4);
  if (strcmp(levelStr, "screen-saver") == 0) {
    targetLevel = NSScreenSaverWindowLevel;
  } else if (strcmp(levelStr, "status") == 0) {
    targetLevel = NSStatusWindowLevel;
  }

  [win setLevel:targetLevel];
  [win setHidesOnDeactivate:NO];
  [win setCollectionBehavior:
    NSWindowCollectionBehaviorCanJoinAllSpaces |
    NSWindowCollectionBehaviorFullScreenAuxiliary |
    NSWindowCollectionBehaviorStationary |
    NSWindowCollectionBehaviorIgnoresCycle];

  CGFloat pH = primaryScreenHeight();
  NSRect desired = NSMakeRect(ex, pH - (ey + eh), ew, eh);
  [win setFrame:desired display:YES animate:NO];

  NSRect actual = [win frame];
  double outX = actual.origin.x;
  double outY = pH - (actual.origin.y + actual.size.height);

  setObjBool(env, result, "ok", true);
  setObjDouble(env, result, "x", outX);
  setObjDouble(env, result, "y", outY);
  setObjDouble(env, result, "width", actual.size.width);
  setObjDouble(env, result, "height", actual.size.height);
  return result;
}

static napi_value GetNotchMetrics(napi_env env, napi_callback_info info) {
  size_t argc = 4;
  napi_value argv[4];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);

  double ex = 0, ey = 0, ew = 0, eh = 0;
  if (argc >= 4) {
    napi_get_value_double(env, argv[0], &ex);
    napi_get_value_double(env, argv[1], &ey);
    napi_get_value_double(env, argv[2], &ew);
    napi_get_value_double(env, argv[3], &eh);
  }

  NSScreen *scr = (ew > 0 && eh > 0) ? findMatchingScreen(ex, ey, ew, eh) : ([NSScreen mainScreen] ?: [NSScreen screens].firstObject);
  napi_value result;
  napi_create_object(env, &result);
  if (!scr) {
    setObjBool(env, result, "ok", false);
    setObjBool(env, result, "hasNotch", false);
    setObjDouble(env, result, "notchWidth", 0);
    setObjDouble(env, result, "notchHeight", 0);
    setObjDouble(env, result, "menuBarHeight", 0);
    return result;
  }

  double notchH = 0.0;
  double notchW = 0.0;
  double leftW = 0.0;
  double rightW = 0.0;
  double menuBarH = MAX(0.0, NSMaxY(scr.frame) - NSMaxY(scr.visibleFrame));

  if (@available(macOS 12.0, *)) {
    NSEdgeInsets insets = scr.safeAreaInsets;
    notchH = insets.top;
    NSRect leftArea = scr.auxiliaryTopLeftArea;
    NSRect rightArea = scr.auxiliaryTopRightArea;
    if (!NSIsEmptyRect(leftArea) && !NSIsEmptyRect(rightArea)) {
      leftW = leftArea.size.width;
      rightW = rightArea.size.width;
      notchW = MAX(0.0, scr.frame.size.width - leftW - rightW);
    }
  }

  bool hasNotch = (notchH > 0.5 && notchW > 10.0) || (notchH >= 30.0);
  if (hasNotch && notchW < 10.0) notchW = 200.0;

  setObjBool(env, result, "ok", true);
  setObjBool(env, result, "hasNotch", hasNotch);
  setObjDouble(env, result, "notchWidth", notchW);
  setObjDouble(env, result, "notchHeight", hasNotch ? notchH : 0.0);
  setObjDouble(env, result, "menuBarHeight", menuBarH);
  setObjDouble(env, result, "leftWingWidth", leftW);
  setObjDouble(env, result, "rightWingWidth", rightW);
  return result;
}

static napi_value SetHitRegions(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);

  napi_value result;
  napi_get_boolean(env, false, &result);
  if (argc < 2) return result;

  NSWindow *win = extractWindowFromBuffer(env, argv[0]);
  if (!win) return result;

  bool isArr = false;
  napi_is_array(env, argv[1], &isArr);
  if (!isArr) return result;

  uint32_t len = 0;
  napi_get_array_length(env, argv[1], &len);
  NSMutableArray<NSValue *> *regs = [NSMutableArray arrayWithCapacity:len];
  for (uint32_t i = 0; i < len && i < 24; i++) {
    napi_value item;
    if (napi_get_element(env, argv[1], i, &item) != napi_ok) continue;
    napi_value vx, vy, vw, vh;
    double rx = 0, ry = 0, rw = 0, rh = 0;
    if (napi_get_named_property(env, item, "x", &vx) == napi_ok) napi_get_value_double(env, vx, &rx);
    if (napi_get_named_property(env, item, "y", &vy) == napi_ok) napi_get_value_double(env, vy, &ry);
    if (napi_get_named_property(env, item, "width", &vw) == napi_ok) napi_get_value_double(env, vw, &rw);
    if (napi_get_named_property(env, item, "height", &vh) == napi_ok) napi_get_value_double(env, vh, &rh);
    if (rw > 0 && rh > 0) {
      [regs addObject:[NSValue valueWithRect:NSMakeRect(rx, ry, rw, rh)]];
    }
  }

  dispatch_async(dispatch_get_main_queue(), ^{
    gHitWin = win;
    gHitRegions = regs;
    evalHitRegionsNow();
    if (regs.count > 0 && !gHitTimer) {
      gHitTimer = [NSTimer timerWithTimeInterval:0.03 repeats:YES block:^(NSTimer * _Nonnull t) {
        evalHitRegionsNow();
      }];
      [[NSRunLoop mainRunLoop] addTimer:gHitTimer forMode:NSRunLoopCommonModes];
    } else if (regs.count == 0 && gHitTimer) {
      [gHitTimer invalidate];
      gHitTimer = nil;
    }
  });

  napi_get_boolean(env, true, &result);
  return result;
}

static napi_value TriggerHaptic(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);

  char kind[32] = "alignment";
  if (argc >= 1) {
    size_t len = 0;
    napi_get_value_string_utf8(env, argv[0], kind, sizeof(kind), &len);
  }

  NSHapticFeedbackPattern pat = NSHapticFeedbackPatternAlignment;
  if (strcmp(kind, "level") == 0) {
    pat = NSHapticFeedbackPatternLevelChange;
  } else if (strcmp(kind, "generic") == 0) {
    pat = NSHapticFeedbackPatternGeneric;
  }

  dispatch_async(dispatch_get_main_queue(), ^{
    [[NSHapticFeedbackManager defaultPerformer]
      performFeedbackPattern:pat
      performanceTime:NSHapticFeedbackPerformanceTimeNow];
  });

  napi_value okVal;
  napi_get_boolean(env, true, &okVal);
  return okVal;
}

/**
 * What is known about the clipboard without reading it (reading makes newer systems ask):
 * count goes up with every copy, secret: a password manager asked everybody to keep out, access: what you chose
 * in System Settings ("default", "ask", "allow", "deny").
 */
static napi_value PasteboardState(napi_env env, napi_callback_info info) {
  NSPasteboard *board = [NSPasteboard generalPasteboard];
  napi_value result;
  napi_create_object(env, &result);
  setObjDouble(env, result, "count", (double)board.changeCount);
  BOOL secret = NO;
  for (NSPasteboardType type in [board types]) {
    if ([type isEqualToString:@"org.nspasteboard.ConcealedType"] ||
        [type isEqualToString:@"org.nspasteboard.TransientType"]) {
      secret = YES;
    }
  }
  setObjBool(env, result, "secret", secret);
  // accessBehavior came with macOS 15.4; asked by name, so that older SDKs build this file too
  const char *access = "allow";
  if ([board respondsToSelector:NSSelectorFromString(@"accessBehavior")]) {
    switch ([[board valueForKey:@"accessBehavior"] integerValue]) {
      case 1: access = "ask"; break;
      case 2: access = "allow"; break;
      case 3: access = "deny"; break;
      default: access = "default"; break;
    }
  }
  napi_value text;
  if (napi_create_string_utf8(env, access, NAPI_AUTO_LENGTH, &text) == napi_ok) {
    napi_set_named_property(env, result, "access", text);
  }
  return result;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    { "configureWindow", NULL, ConfigureWindow, NULL, NULL, NULL, napi_default, NULL },
    { "getNotchMetrics", NULL, GetNotchMetrics, NULL, NULL, NULL, napi_default, NULL },
    { "setHitRegions", NULL, SetHitRegions, NULL, NULL, NULL, napi_default, NULL },
    { "triggerHaptic", NULL, TriggerHaptic, NULL, NULL, NULL, napi_default, NULL },
    { "pasteboardState", NULL, PasteboardState, NULL, NULL, NULL, napi_default, NULL }
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  return exports;
}

NAPI_MODULE(darwin_window, Init)

#endif
