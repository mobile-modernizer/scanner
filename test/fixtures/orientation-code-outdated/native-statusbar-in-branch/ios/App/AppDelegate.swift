import UIKit

func isLandscape(_ scene: UIWindowScene?) -> Bool {
  if #available(iOS 13, *) {
    return scene?.interfaceOrientation.isLandscape ?? false
  } else {
    return UIApplication.shared.statusBarOrientation.isLandscape
  }
}
