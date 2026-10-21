#import <ExpoModulesCore/ExpoFabricViewObjC.h>

// Fabric's unmount hook (`RCTComponentViewProtocol`): called for a view that is unmounted and not
// recycled, which Expo views never are. ExpoModulesCore implements it but doesn't declare it in a
// header Swift can see, so RNGoogleMapsView couldn't override it without this.
@interface ExpoFabricViewObjC (RNGoogleMapsInvalidate)
- (void)invalidate;
@end
