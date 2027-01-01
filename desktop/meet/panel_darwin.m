#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

extern void meetWasLeft(void);
extern void meetInChrome(char *address);
extern void googleDone(int signedIn);
extern void googleCame(char *link);
extern void googleSignedInIs(int ask, int yes);

// Google Meet, over the office in the same window. It is a page of its own beside the offices: neither can reach the other.
@interface MeetPanel : NSView <WKNavigationDelegate, WKUIDelegate>
@property(strong) WKWebView *page;
@property(strong) NSTextField *title;
@property(strong) NSButton *size;
@property(copy) NSString *address;
@property BOOL small;
@property BOOL google; // somebody signs in to Google here, before their first Meet in this office
@property BOOL office; // somebody signs in to the office with Google here, so its Meet knows them afterwards
@property int grip; // which edges somebody holds; MOVE is the bar
@property NSPoint from;
@property NSRect held;
@end

static const CGFloat RAIL = 68, BAR = 40, EDGE = 7, CORNER = 18;
static const NSSize LEAST = {330, 240};
enum { LEFT = 1, RIGHT = 2, BOTTOM = 4, TOP = 8, MOVE = 16 };
static NSString *const PLACE = @"meetSmall"; // how the small one was left: from the right, from below, width, height
static MeetPanel *panel;
static void shutPanel(void);

// Every office has its own; who signs in to Google here stays signed in.
static WKWebsiteDataStore *storeOf(NSString *profile) {
	NSUUID *own = [[NSUUID alloc] initWithUUIDString:profile];
	if (@available(macOS 14.0, *))
		if (own) return [WKWebsiteDataStore dataStoreForIdentifier:own];
	return WKWebsiteDataStore.defaultDataStore;
}

static BOOL within(NSString *host, NSString *domain) {
	return [host isEqualToString:domain] || [host hasSuffix:[@"." stringByAppendingString:domain]];
}

@implementation MeetPanel

- (NSButton *)button:(NSString *)text action:(SEL)action {
	NSButton *button = [NSButton buttonWithTitle:text target:self action:action];
	button.bezelStyle = NSBezelStyleRounded;
	return button;
}

- (instancetype)initWithAddress:(NSString *)address profile:(NSString *)profile mode:(int)mode {
	self = [super initWithFrame:NSMakeRect(0, 0, 800, 600)];
	BOOL google = mode == 1, office = mode == 2;
	self.address = address;
	self.google = google;
	self.office = office;
	self.wantsLayer = YES;
	self.layer.cornerRadius = 14;
	self.layer.masksToBounds = YES;
	self.layer.backgroundColor = [NSColor colorWithSRGBRed:0.106 green:0.165 blue:0.255 alpha:1].CGColor;
	self.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];

	WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
	// Meet asks for Safari, which has the same engine as this view, but the view does not say so by itself.
	NSString *safari = [NSBundle bundleWithPath:@"/Applications/Safari.app"].infoDictionary[@"CFBundleShortVersionString"] ?: @"18.0";
	configuration.applicationNameForUserAgent = [NSString stringWithFormat:@"Version/%@ Safari/605.1.15", safari];
	configuration.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
	configuration.websiteDataStore = storeOf(profile);
	self.page = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:configuration];
	self.page.navigationDelegate = self;
	self.page.UIDelegate = self;
	[self addSubview:self.page];

	self.title = [NSTextField labelWithString:office ? @"Sign in with Google" : google ? @"Sign in to Google" : @"Google Meet"];
	self.title.font = [NSFont systemFontOfSize:13 weight:NSFontWeightSemibold];
	self.title.lineBreakMode = NSLineBreakByTruncatingTail;
	self.size = [self button:@"Smaller" action:@selector(resize)];
	NSButton *leave = [self button:google || office ? @"Cancel" : @"Leave" action:@selector(leave)];
	leave.contentTintColor = NSColor.systemRedColor;
	NSButton *chrome = [self button:office ? @"Use my browser" : @"Open in Chrome" action:@selector(chrome)];
	self.size.hidden = google || office;
	chrome.hidden = google;
	NSStackView *bar = [NSStackView stackViewWithViews:@[self.title, self.size, chrome, leave]];
	bar.translatesAutoresizingMaskIntoConstraints = YES;
	bar.distribution = NSStackViewDistributionFill;
	bar.alignment = NSLayoutAttributeCenterY;
	bar.edgeInsets = NSEdgeInsetsMake(0, 14, 0, 10);
	[self.title setContentHuggingPriority:1 forOrientation:NSLayoutConstraintOrientationHorizontal];
	[self.title setContentCompressionResistancePriority:1 forOrientation:NSLayoutConstraintOrientationHorizontal];
	[self addSubview:bar];
	[self.page loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:address]]];
	return self;
}

// Everything here counts from the bottom left.
- (void)put:(NSRect)at {
	if (self.superview.isFlipped) at.origin.y = NSHeight(self.superview.bounds) - NSMaxY(at);
	self.frame = at;
}

- (void)place { // the buttons of the office below it stay free
	NSSize all = self.superview.bounds.size;
	if (!self.small) return [self put:NSMakeRect(RAIL + 14, 104, all.width - RAIL - 28, all.height - 104 - 14)];
	NSRect kept = NSMakeRect(14, 104, 460, 340);
	NSString *was = [NSUserDefaults.standardUserDefaults stringForKey:PLACE];
	if (was) kept = NSRectFromString(was);
	CGFloat width = MIN(MAX(kept.size.width, LEAST.width), all.width - RAIL), height = MIN(MAX(kept.size.height, LEAST.height), all.height);
	CGFloat x = all.width - kept.origin.x - width;
	[self put:NSMakeRect(MAX(RAIL, MIN(x, all.width - width)), MAX(0, MIN(kept.origin.y, all.height - height)), width, height)];
}

// The small one goes where somebody drags its bar, and gets another size at every edge and corner.
- (int)gripAt:(NSPoint)p {
	NSSize size = self.bounds.size;
	if (!self.small || !NSPointInRect(p, self.bounds)) return 0;
	BOOL left = p.x < EDGE, right = p.x > size.width - EDGE, bottom = p.y < EDGE, top = p.y > size.height - EDGE;
	if (left || right || bottom || top) { // a corner reaches further along the edges
		left = p.x < CORNER; right = p.x > size.width - CORNER; bottom = p.y < CORNER; top = p.y > size.height - CORNER;
		return (left ? LEFT : 0) | (right ? RIGHT : 0) | (bottom ? BOTTOM : 0) | (top ? TOP : 0);
	}
	return p.y > size.height - BAR ? MOVE : 0;
}

- (NSView *)hitTest:(NSPoint)point {
	NSView *hit = [super hitTest:point];
	if (!hit) return nil;
	int grip = [self gripAt:[self convertPoint:point fromView:self.superview]];
	return grip && !(grip == MOVE && [hit isKindOfClass:NSButton.class]) ? self : hit;
}

- (BOOL)mouseDownCanMoveWindow { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }

- (void)mouseDown:(NSEvent *)event {
	self.grip = [self gripAt:[self convertPoint:event.locationInWindow fromView:nil]];
	self.from = event.locationInWindow;
	self.held = self.frame;
	if (self.superview.isFlipped) self.held = NSOffsetRect(self.held, 0, NSHeight(self.superview.bounds) - NSMaxY(self.held) - NSMinY(self.held));
}

- (void)mouseDragged:(NSEvent *)event {
	if (!self.grip) return;
	NSSize all = self.superview.bounds.size;
	CGFloat dx = event.locationInWindow.x - self.from.x, dy = event.locationInWindow.y - self.from.y;
	CGFloat left = NSMinX(self.held), right = NSMaxX(self.held), bottom = NSMinY(self.held), top = NSMaxY(self.held);
	if (self.grip == MOVE) {
		dx = MAX(RAIL - left, MIN(dx, all.width - right));
		dy = MAX(-bottom, MIN(dy, all.height - top));
		left += dx; right += dx; bottom += dy; top += dy;
	}
	if (self.grip & LEFT) left = MAX(RAIL, MIN(left + dx, right - LEAST.width));
	if (self.grip & RIGHT) right = MIN(all.width, MAX(right + dx, left + LEAST.width));
	if (self.grip & BOTTOM) bottom = MAX(0, MIN(bottom + dy, top - LEAST.height));
	if (self.grip & TOP) top = MIN(all.height, MAX(top + dy, bottom + LEAST.height));
	[self put:NSMakeRect(left, bottom, right - left, top - bottom)];
	[NSUserDefaults.standardUserDefaults setObject:NSStringFromRect(NSMakeRect(all.width - right, bottom, right - left, top - bottom)) forKey:PLACE];
}

- (void)mouseUp:(NSEvent *)event { self.grip = 0; }

- (void)updateTrackingAreas {
	[super updateTrackingAreas];
	for (NSTrackingArea *area in self.trackingAreas) [self removeTrackingArea:area];
	[self addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingMouseMoved | NSTrackingCursorUpdate | NSTrackingActiveInKeyWindow | NSTrackingInVisibleRect owner:self userInfo:nil]];
}

- (void)cursorUpdate:(NSEvent *)event { [self mouseMoved:event]; }

- (void)mouseMoved:(NSEvent *)event {
	NSPoint p = [self convertPoint:event.locationInWindow fromView:nil];
	int grip = [self gripAt:p];
	if (!grip || grip == MOVE) {
		if (p.y > self.bounds.size.height - BAR) [NSCursor.arrowCursor set]; // the page has its own
		return;
	}
	if (@available(macOS 15.0, *)) { // with an arrow for the corners
		NSCursorFrameResizePosition at = (grip & LEFT ? NSCursorFrameResizePositionLeft : 0) | (grip & RIGHT ? NSCursorFrameResizePositionRight : 0) | (grip & TOP ? NSCursorFrameResizePositionTop : 0) | (grip & BOTTOM ? NSCursorFrameResizePositionBottom : 0);
		[[NSCursor frameResizeCursorFromPosition:at inDirections:NSCursorFrameResizeDirectionsAll] set];
	} else if (grip & (LEFT | RIGHT)) [NSCursor.resizeLeftRightCursor set];
	else [NSCursor.resizeUpDownCursor set];
}

- (void)resizeWithOldSuperviewSize:(NSSize)old { [self place]; }

- (void)layout {
	[super layout];
	NSSize size = self.bounds.size;
	for (NSView *view in self.subviews)
		view.frame = view == self.page ? NSMakeRect(0, 0, size.width, size.height - BAR) : NSMakeRect(0, size.height - BAR, size.width, BAR);
}

- (void)resize {
	self.small = !self.small;
	self.size.title = self.small ? @"Larger" : @"Smaller";
	[self place];
}

- (void)leave {
	BOOL google = self.google;
	shutPanel();
	if (google) googleDone(0);
	else meetWasLeft();
}

- (void)chrome {
	char *address = (char *)self.address.UTF8String;
	meetInChrome(address);
	shutPanel();
}

static void shutPanel(void) {
	if (!panel) return;
	if (@available(macOS 12.0, *)) {
		[panel.page setCameraCaptureState:WKMediaCaptureStateNone completionHandler:nil];
		[panel.page setMicrophoneCaptureState:WKMediaCaptureStateNone completionHandler:nil];
	}
	[panel.page stopLoading];
	panel.page.navigationDelegate = nil;
	panel.page.UIDelegate = nil;
	[panel.page loadHTMLString:@"" baseURL:nil];
	[panel removeFromSuperview];
	panel = nil;
}

// Only Google is in here, so nobody types a password into another page. Everything else opens in the browser.
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
	NSURL *url = action.request.URL;
	if (self.office && [url.scheme isEqualToString:@"app.office.desktop"]) { // Google sends them back to the app: that is us
		decide(WKNavigationActionPolicyCancel);
		char *link = (char *)url.absoluteString.UTF8String;
		googleCame(link);
		if (panel == self) shutPanel();
		return;
	}
	if (action.targetFrame && !action.targetFrame.isMainFrame) return decide(WKNavigationActionPolicyAllow);
	// An office with a client of the other kind gets the answer on a port of this computer.
	if (self.office && action.targetFrame && [url.scheme isEqualToString:@"http"] && [url.host isEqualToString:@"127.0.0.1"]) return decide(WKNavigationActionPolicyAllow);
	if (action.targetFrame && [url.scheme isEqualToString:@"https"] && (within(url.host, @"google.com") || within(url.host, @"youtube.com"))) return decide(WKNavigationActionPolicyAllow);
	decide(WKNavigationActionPolicyCancel);
	if (action.navigationType == WKNavigationTypeLinkActivated && [url.scheme isEqualToString:@"https"]) [NSWorkspace.sharedWorkspace openURL:url];
}

- (WKWebView *)webView:(WKWebView *)view createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
	return nil;
}

- (void)webView:(WKWebView *)view didCommitNavigation:(WKNavigation *)navigation {
	if (self.google && [view.URL.host isEqualToString:@"meet.google.com"]) { // Google let them through: they are signed in
		if (panel == self) shutPanel();
		googleDone(1);
		return;
	}
	self.title.stringValue = [self.office ? @"Sign in with Google  ·  " : self.google ? @"Sign in to Google  ·  " : @"Google Meet  ·  " stringByAppendingString:view.URL.host ?: @""];
}

- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
	if (error.code != NSURLErrorCancelled && error.code != 102) self.title.stringValue = [@"Google Meet did not load: " stringByAppendingString:error.localizedDescription];
}

- (void)webView:(WKWebView *)view requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type decisionHandler:(void (^)(WKPermissionDecision))decide API_AVAILABLE(macos(12.0)) {
	decide(frame.isMainFrame && [origin.protocol isEqualToString:@"https"] && [origin.host isEqualToString:@"meet.google.com"] ? WKPermissionDecisionGrant : WKPermissionDecisionDeny);
}

@end

// Whether this office is signed in to Google, by the cookie that Google keeps for that. The cookies of a profile only
// answer while a page of it is there, so an empty one is, until they did.
void googleSignedIn(const char *profile, int ask) {
	WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
	configuration.websiteDataStore = storeOf(@(profile));
	WKWebView *page = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:configuration];
	[page loadHTMLString:@"" baseURL:[NSURL URLWithString:@"https://accounts.google.com/"]];
	dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 300 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
		[configuration.websiteDataStore.httpCookieStore getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) {
			int yes = 0;
			for (NSHTTPCookie *cookie in cookies)
				if ([cookie.domain hasSuffix:@"google.com"] && cookie.value.length && ([cookie.name isEqualToString:@"SID"] || [cookie.name isEqualToString:@"__Secure-1PSID"] || [cookie.name isEqualToString:@"__Secure-3PSID"])) yes = 1;
			NSLog(@"Google in the browser of this office: %lu cookies, signed in: %d", (unsigned long)cookies.count, yes);
			[page stopLoading]; // it stayed until here
			googleSignedInIs(ask, yes);
		}];
	});
}

void openMeet(void *window, const char *address, const char *profile, int mode) {
	NSString *text = @(address);
	if (panel && [panel.address isEqualToString:text]) return; // it is there
	shutPanel();
	panel = [[MeetPanel alloc] initWithAddress:text profile:@(profile) mode:mode];
	NSView *all = ((__bridge NSWindow *)window).contentView;
	[all addSubview:panel positioned:NSWindowAbove relativeTo:nil];
	[panel place];
}

void shutMeet(void) { shutPanel(); }

void shutSignIn(void) {
	if (panel.office) shutPanel();
}

void forgetMeet(const char *profile) {
	NSUUID *own = [[NSUUID alloc] initWithUUIDString:@(profile)];
	if (@available(macOS 14.0, *)) {
		if (!own) return;
		// Its content goes at once. The store itself only can when nothing uses it any more.
		[[WKWebsiteDataStore dataStoreForIdentifier:own] removeDataOfTypes:WKWebsiteDataStore.allWebsiteDataTypes modifiedSince:NSDate.distantPast completionHandler:^{
			dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
				[WKWebsiteDataStore removeDataStoreForIdentifier:own completionHandler:^(NSError *error) { if (error) NSLog(@"an empty store of Google Meet stays: %@", error.localizedDescription); }];
			});
		}];
	}
}
