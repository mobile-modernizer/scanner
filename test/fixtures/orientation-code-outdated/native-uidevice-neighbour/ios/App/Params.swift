import UIKit

func params(_ value: Int) -> NSMutableDictionary {
  let params = NSMutableDictionary()
  let name = UIDevice.current.name
  params.setValue(value, forKey: "orientation")
  let model = UIDevice.current.model; UserDefaults.standard.setValue(model, forKey: "orientation")
  params.setValue(name, forKey: "name")
  return params
}
