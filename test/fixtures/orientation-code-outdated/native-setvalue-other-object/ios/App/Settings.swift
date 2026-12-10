import Foundation

func remember(_ value: Int) {
  UserDefaults.standard.setValue(value, forKey: "orientation")
}

func current(_ scene: UIWindowScene) -> UIInterfaceOrientation {
  let statusBarOrientation = scene.interfaceOrientation
  return statusBarOrientation
}
