import UIKit
import WebKit
import Capacitor

/// Paints the areas behind the clock and the home bar in the page's own colour.
/// Capacitor gives them one fixed colour, which left a black band above the light
/// theme. The page already announces its colour in <meta name="theme-color">
/// (index.html and src/hooks/useTheme.tsx), so this follows it, live.
class FitFlowViewController: CAPBridgeViewController {
    private var themeColorObservation: NSKeyValueObservation?
    /// Covers the page where it scrolls up behind the clock.
    private let clockStrip = UIView()

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        addClockStrip()
        themeColorObservation = webView?.observe(\.themeColor, options: [.initial, .new]) { [weak self] webView, _ in
            DispatchQueue.main.async { self?.follow(webView.themeColor) }
        }
    }

    private func addClockStrip() {
        guard let webView = webView else { return }
        clockStrip.backgroundColor = webView.backgroundColor
        clockStrip.isUserInteractionEnabled = false // a tap on the clock still scrolls to the top
        clockStrip.translatesAutoresizingMaskIntoConstraints = false
        webView.addSubview(clockStrip)
        NSLayoutConstraint.activate([
            clockStrip.topAnchor.constraint(equalTo: webView.topAnchor),
            clockStrip.leadingAnchor.constraint(equalTo: webView.leadingAnchor),
            clockStrip.trailingAnchor.constraint(equalTo: webView.trailingAnchor),
            clockStrip.bottomAnchor.constraint(equalTo: webView.safeAreaLayoutGuide.topAnchor)
        ])
    }

    private func follow(_ color: UIColor?) {
        // No colour yet (the page is still loading): keep the launch colour.
        guard let color = color else { return }
        webView?.backgroundColor = color
        webView?.scrollView.backgroundColor = color
        clockStrip.backgroundColor = color
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0
        guard color.getRed(&red, green: &green, blue: &blue, alpha: nil) else { return }
        let brightness = 0.299 * red + 0.587 * green + 0.114 * blue
        setStatusBarStyle(brightness > 0.5 ? .darkContent : .lightContent)
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
