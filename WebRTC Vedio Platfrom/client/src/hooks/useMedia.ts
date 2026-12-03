import { useCallback, useEffect, useRef, useState } from 'react';

export interface MediaController {
  stream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  error: string | null;
  request: () => Promise<MediaStream | null>;
  toggleMic: () => boolean;
  toggleCam: () => boolean;
  stop: () => void;
}

export function useMedia(): MediaController {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<MediaStreamTrack | null>(null);
  const videoRef = useRef<MediaStreamTrack | null>(null);
  const pendingRef = useRef<Promise<MediaStream | null> | null>(null);

  const request = useCallback(async (): Promise<MediaStream | null> => {
    if (streamRef.current) return streamRef.current;
    if (pendingRef.current) return pendingRef.current;

    pendingRef.current = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera and microphone are not available in this browser. You can still chat when connected.');
        setAudioEnabled(false);
        setVideoEnabled(false);
        return null;
      }
      try {
        const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        const audio = media.getAudioTracks()[0] || null;
        const video = media.getVideoTracks()[0] || null;
        if (audio) audio.enabled = false;
        if (video) video.enabled = true;

        const display = new MediaStream();
        if (audio) display.addTrack(audio);
        if (video) display.addTrack(video);

        streamRef.current = display;
        audioRef.current = audio;
        videoRef.current = video;
        setStream(display);
        setAudioEnabled(Boolean(audio && audio.enabled));
        setVideoEnabled(Boolean(video && video.enabled));
        setError(null);
        return display;
      } catch (cause) {
        console.error('getUserMedia failed:', cause);
        setError('Camera/microphone access was not granted. You can still join and chat when connected.');
        setAudioEnabled(false);
        setVideoEnabled(false);
        return null;
      } finally {
        pendingRef.current = null;
      }
    })();

    return pendingRef.current;
  }, []);

  const toggleMic = useCallback((): boolean => {
    const audio = audioRef.current;
    if (!audio) {
      setError('No microphone track available.');
      setAudioEnabled(false);
      return false;
    }
    const enabled = !audio.enabled;
    audio.enabled = enabled;
    setAudioEnabled(enabled);
    setError(null);
    return enabled;
  }, []);

  const toggleCam = useCallback((): boolean => {
    const video = videoRef.current;
    const display = streamRef.current;
    if (!video || !display) {
      setError('No camera track available.');
      setVideoEnabled(false);
      return false;
    }
    const enabled = !video.enabled;
    video.enabled = enabled;
    const tracks = display.getTracks().filter((track) => track !== video);
    if (enabled) tracks.unshift(video);
    const nextStream = new MediaStream(tracks);
    streamRef.current = nextStream;
    setStream(nextStream);
    setVideoEnabled(enabled);
    setError(null);
    return enabled;
  }, []);

  const stop = useCallback(() => {
    for (const track of [audioRef.current, videoRef.current]) {
      try { track?.stop(); } catch { /* already stopped */ }
    }
    audioRef.current = null;
    videoRef.current = null;
    streamRef.current = null;
    setStream(null);
    setAudioEnabled(false);
    setVideoEnabled(false);
  }, []);

  useEffect(() => () => {
    for (const track of [audioRef.current, videoRef.current]) {
      try { track?.stop(); } catch { /* already stopped */ }
    }
  }, []);

  return { stream, audioEnabled, videoEnabled, error, request, toggleMic, toggleCam, stop };
}
