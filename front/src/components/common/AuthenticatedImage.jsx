import { useEffect, useRef, useState } from "react";

import useAuthenticatedMediaUrl from "../../hooks/useAuthenticatedMediaUrl.js";

export default function AuthenticatedImage({ src, version, loading, ...props }) {
  const image = useRef(null);
  const [isNearViewport, setIsNearViewport] = useState(false);
  const deferFetch = loading === "lazy" && typeof IntersectionObserver !== "undefined";
  const { url } = useAuthenticatedMediaUrl(!deferFetch || isNearViewport ? src : null, version);

  useEffect(() => {
    if (!deferFetch || isNearViewport) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setIsNearViewport(true);
      observer.disconnect();
    }, { rootMargin: "200px" });
    observer.observe(image.current);
    return () => observer.disconnect();
  }, [deferFetch, isNearViewport]);

  return <img {...props} ref={image} src={url ?? undefined} />;
}
