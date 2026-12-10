import UIKit

func showPortrait() {
  let device = UIDevice.current

  device.setValue(UIInterfaceOrientation.portrait.rawValue, forKey: "orientation")
}
