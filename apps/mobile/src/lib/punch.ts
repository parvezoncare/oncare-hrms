import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";

export interface Position {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

/** Where the phone is now. Asks permission the first time. The error text is meant to be shown as it is. */
export async function currentPosition(): Promise<Position> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") throw new Error("Allow location for this app in your phone's settings. Your centre checks that you are there when you punch.");
  if (!(await Location.hasServicesEnabledAsync())) throw new Error("Turn on location on your phone, then try again.");
  try {
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy ?? null };
  } catch {
    throw new Error("Could not find where you are. Move to a place with a clear sky or a better signal, then try again.");
  }
}

/** A small front-camera photo as a JPEG data URL, as the server wants it (well under 450 KB). */
export async function takeSelfie(): Promise<string> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (perm.status !== "granted") throw new Error("Allow the camera for this app in your phone's settings. Your centre asks for a selfie with each punch.");
  const shot = await ImagePicker.launchCameraAsync({ cameraType: ImagePicker.CameraType.front, allowsEditing: false, quality: 0.7 });
  const asset = shot.canceled ? null : shot.assets[0];
  if (!asset) throw new Error("Take a selfie to punch.");
  const context = ImageManipulator.manipulate(asset.uri);
  context.resize({ width: 480 });
  const image = await context.renderAsync();
  const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
  if (!out.base64) throw new Error("Could not prepare the photo. Try again.");
  return `data:image/jpeg;base64,${out.base64}`;
}
