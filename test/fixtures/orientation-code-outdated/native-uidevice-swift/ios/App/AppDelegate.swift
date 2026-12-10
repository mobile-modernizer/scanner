import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func showPortrait() {
    UIDevice.current.setValue(UIInterfaceOrientation.portrait.rawValue, forKey: "orientation")
  }
}
