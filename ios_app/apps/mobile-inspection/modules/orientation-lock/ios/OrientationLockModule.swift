import ExpoModulesCore
import ObjectiveC
import UIKit

/// Holds the screen in the orientation it's in, for tire close-up scans: the
/// tech turns the device to line a value up on the sidewall, and the screen
/// mustn't turn with it.
///
/// The app supports iPad multitasking, so iPadOS ignores the orientations a
/// view controller allows (React Native's Modal `supportedOrientations`) and
/// refuses orientation changes the app asks for. iOS 26 added
/// `prefersInterfaceOrientationLocked` for this. The view controllers on screen
/// are React Native's, so while locked every view controller answers yes. The
/// system holds the orientation while the app fills the screen, not while it
/// shares it; before iOS 26 nothing is locked.
public class OrientationLockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OrientationLock")

    Function("setLocked") { (locked: Bool) in
      DispatchQueue.main.async {
        OrientationLock.setLocked(locked)
      }
    }
  }
}

enum OrientationLock {
  /// Read and written on the main thread only.
  static var isLocked = false
  private static var answersLockPreference = false

  static func setLocked(_ locked: Bool) {
    guard #available(iOS 26.0, *), locked != isLocked else { return }
    if !answersLockPreference {
      answersLockPreference = true
      guard
        let uikit = class_getInstanceMethod(
          UIViewController.self,
          #selector(getter: UIViewController.prefersInterfaceOrientationLocked)
        ),
        let lock = class_getInstanceMethod(
          UIViewController.self,
          #selector(getter: UIViewController.orientationLock_prefersInterfaceOrientationLocked)
        )
      else { return }
      method_exchangeImplementations(uikit, lock)
    }
    isLocked = locked
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
      for window in scene.windows {
        var controller = window.rootViewController
        while let current = controller {
          current.setNeedsUpdateOfPrefersInterfaceOrientationLocked()
          controller = current.presentedViewController
        }
      }
    }
  }
}

extension UIViewController {
  /// Swapped with UIKit's `prefersInterfaceOrientationLocked` getter, so the
  /// call to this getter inside it runs UIKit's.
  @objc fileprivate var orientationLock_prefersInterfaceOrientationLocked: Bool {
    OrientationLock.isLocked || self.orientationLock_prefersInterfaceOrientationLocked
  }
}
