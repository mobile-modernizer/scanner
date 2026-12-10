import UIKit

final class Rotation {
  let app = Host.shared

  func isLandscape() -> Bool {
    return app.statusBarOrientation.isLandscape
  }
}
