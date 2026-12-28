import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";

export interface Position {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  /** A readable name for the spot ("MG Road, Bengaluru"), when the phone could look one up. */
  place: string | null;
}

/**
 * Turns a position into a short street-level name using the phone's own geocoder. It needs
 * network, so it gives up after a few seconds: the punch must never wait on it.
 */
export async function placeName(latitude: number, longitude: number): Promise<string | null> {
  try {
    const found = await Promise.race([Location.reverseGeocodeAsync({ latitude, longitude }), new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
    const a = found?.[0];
    if (!a) return null;
    const parts = [a.street ?? a.name, a.district ?? a.subregion, a.city].filter((p): p is string => !!p && p.trim() !== "");
    const unique = parts.filter((p, i) => parts.indexOf(p) === i).slice(0, 3);
    return unique.length ? unique.join(", ").slice(0, 160) : null;
  } catch {
    return null;
  }
}

/** Where the phone is now. Asks permission the first time. The error text is meant to be shown as it is. */
export async function currentPosition(): Promise<Position> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") throw new Error("Allow location for this app in your phone's settings. Your attendance is saved with the place you punch from.");
  if (!(await Location.hasServicesEnabledAsync())) throw new Error("Turn on location on your phone, then try again.");
  try {
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const { latitude, longitude } = p.coords;
    return { latitude, longitude, accuracy: p.coords.accuracy ?? null, place: await placeName(latitude, longitude) };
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
