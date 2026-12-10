import UIKit

func showPortrait(_ scene: UIWindowScene?) {
  if #available(iOS 16, *) {
    scene?.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait))
  } else {
    UIDevice.current.setValue(UIInterfaceOrientation.portrait.rawValue, forKey: "orientation")
  }
}
