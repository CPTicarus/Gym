import { getBodyPhotoBlob, getBodyPhotoExampleBlob } from "../api/body.js";
import useAuthenticatedMediaUrl from "./useAuthenticatedMediaUrl.js";

const LOADERS = {
  member: getBodyPhotoBlob,
  example: getBodyPhotoExampleBlob,
};

export function useBodyPhotoUrl(photoId, kind = "member", version) {
  return useAuthenticatedMediaUrl(photoId, version, LOADERS[kind]);
}
