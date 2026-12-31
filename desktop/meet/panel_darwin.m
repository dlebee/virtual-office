#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

extern void meetWasLeft(void);
extern void meetInChrome(char *address);

// Google Meet, over the office in the same window. It is a page of its own beside the offices: neither can reach the other.
@interface MeetPanel : NSView <WKNavigationDelegate, WKUIDelegate>
@property(strong) WKWebView *page;
@property(strong) NSTextField *title;
@property(strong) NSButton *size;
@property(copy) NSString *address;
@property BOOL small;
@end

static const CGFloat RAIL = 68, BAR = 40;
static MeetPanel *panel;
static void shutPanel(void);

static BOOL within(NSString *host, NSString *domain) {
	return [host isEqualToString:domain] || [host hasSuffix:[@"." stringByAppendingString:domain]];
}

@implementation MeetPanel

- (NSButton *)button:(NSString *)text action:(SEL)action {
	NSButton *button = [NSButton buttonWithTitle:text target:self action:action];
	button.bezelStyle = NSBezelStyleRounded;
	return button;
}

- (instancetype)initWithAddress:(NSString *)address {
	self = [super initWithFrame:NSMakeRect(0, 0, 800, 600)];
	self.address = address;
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
	if (@available(macOS 14.0, *)) // apart from the offices; who signs in to Google here stays signed in
		configuration.websiteDataStore = [WKWebsiteDataStore dataStoreForIdentifier:[[NSUUID alloc] initWithUUIDString:@"6B0C1F0E-3B0B-4C39-9A53-0E5B8C6D7A11"]];
	self.page = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:configuration];
	self.page.navigationDelegate = self;
	self.page.UIDelegate = self;
	[self addSubview:self.page];

	self.title = [NSTextField labelWithString:@"Google Meet"];
	self.title.font = [NSFont systemFontOfSize:13 weight:NSFontWeightSemibold];
	self.title.lineBreakMode = NSLineBreakByTruncatingTail;
	self.size = [self button:@"Smaller" action:@selector(resize)];
	NSButton *leave = [self button:@"Leave" action:@selector(leave)];
	leave.contentTintColor = NSColor.systemRedColor;
	NSStackView *bar = [NSStackView stackViewWithViews:@[self.title, self.size, [self button:@"Open in Chrome" action:@selector(chrome)], leave]];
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

- (void)place { // the buttons of the office below it stay free
	NSRect all = self.superview.bounds;
	NSRect at = NSMakeRect(RAIL + 14, 104, NSWidth(all) - RAIL - 28, NSHeight(all) - 104 - 14);
	if (self.small) at = NSMakeRect(NSMaxX(at) - 460, 104, 460, 340);
	if (self.superview.isFlipped) at.origin.y = NSHeight(all) - NSMaxY(at);
	self.frame = at;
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

- (void)leave { shutPanel(); meetWasLeft(); }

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
	if (action.targetFrame && !action.targetFrame.isMainFrame) return decide(WKNavigationActionPolicyAllow);
	if (action.targetFrame && [url.scheme isEqualToString:@"https"] && (within(url.host, @"google.com") || within(url.host, @"youtube.com"))) return decide(WKNavigationActionPolicyAllow);
	decide(WKNavigationActionPolicyCancel);
	if (action.navigationType == WKNavigationTypeLinkActivated && [url.scheme isEqualToString:@"https"]) [NSWorkspace.sharedWorkspace openURL:url];
}

- (WKWebView *)webView:(WKWebView *)view createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
	return nil;
}

- (void)webView:(WKWebView *)view didCommitNavigation:(WKNavigation *)navigation {
	self.title.stringValue = [@"Google Meet  ·  " stringByAppendingString:view.URL.host ?: @""];
}

- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
	if (error.code != NSURLErrorCancelled && error.code != 102) self.title.stringValue = [@"Google Meet did not load: " stringByAppendingString:error.localizedDescription];
}

- (void)webView:(WKWebView *)view requestMediaCapturePermissionForOrigin:(WKSecurityOrigin *)origin initiatedByFrame:(WKFrameInfo *)frame type:(WKMediaCaptureType)type decisionHandler:(void (^)(WKPermissionDecision))decide API_AVAILABLE(macos(12.0)) {
	decide(frame.isMainFrame && [origin.protocol isEqualToString:@"https"] && [origin.host isEqualToString:@"meet.google.com"] ? WKPermissionDecisionGrant : WKPermissionDecisionDeny);
}

@end

void openMeet(void *window, const char *address) {
	NSString *text = @(address);
	if (panel && [panel.address isEqualToString:text]) return; // it is there
	shutPanel();
	panel = [[MeetPanel alloc] initWithAddress:text];
	NSView *all = ((__bridge NSWindow *)window).contentView;
	[all addSubview:panel positioned:NSWindowAbove relativeTo:nil];
	[panel place];
}

void shutMeet(void) { shutPanel(); }
