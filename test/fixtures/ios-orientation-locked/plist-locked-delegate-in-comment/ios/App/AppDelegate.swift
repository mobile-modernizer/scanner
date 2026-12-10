import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  // Later: application(_:supportedInterfaceOrientationsFor window:) may return .all
  /* supportedInterfaceOrientationsForWindow: in the old delegate */
  let note = "supportedInterfaceOrientationsFor window: is not implemented yet"
}
