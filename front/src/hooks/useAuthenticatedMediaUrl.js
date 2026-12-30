import { useEffect, useState } from "react";

import axiosClient from "../api/axiosClient.js";

async function fetchMedia(source, version, signal) {
  const { data } = await axiosClient.get(source, {
    params: version ? { v: version } : undefined,
    responseType: "blob",
    signal,
  });
  return data;
}

// Browser media elements cannot send the app's Authorization header. Fetch
// the bytes through the API and revoke the local URL when the media leaves.
export default function useAuthenticatedMediaUrl(source, version, load = fetchMedia) {
  const [url, setUrl] = useState(null);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    setUrl(null);
    setHasFailed(false);
    if (!source) return;

    const controller = new AbortController();
    let objectUrl;

    load(source, version, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHasFailed(true);
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source, version, load]);

  return { url, hasFailed };
}
