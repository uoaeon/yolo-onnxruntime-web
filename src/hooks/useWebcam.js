import { useState, useCallback } from "react";
import { useLanguage } from "../i18n/LanguageContext";

export const useWebcam = (videoRef) => {
  const [cameras, setCameras] = useState([]);
  const [cameraStatus, setCameraStatus] = useState({ msg: "", color: "", key: "" });
  const { t } = useLanguage();

  const getCameras = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter(
        (device) => device.kind === "videoinput"
      );

      // If no labels, try requesting permission
      if (videoDevices.length > 0 && !videoDevices[0].label) {
        try {
          const tempStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
          tempStream.getTracks().forEach((track) => track.stop());

          const updatedDevices =
            await navigator.mediaDevices.enumerateDevices();
          const updatedVideoDevices = updatedDevices.filter(
            (device) => device.kind === "videoinput"
          );

          setCameras(updatedVideoDevices);
          return updatedVideoDevices;
        } catch (err) {
          console.error("Error getting camera permissions:", err);
          setCameras(videoDevices);
          return videoDevices;
        }
      } else {
        setCameras(videoDevices);
        return videoDevices;
      }
    } catch (err) {
      console.error("Error enumerating devices:", err);
      setCameras([]);
      return [];
    }
  }, []);

  const openCamera = useCallback(
    async (deviceId) => {
      if (!videoRef.current) return;

      try {
        setCameraStatus({ msg: t("Opening camera..."), color: "blue", key: "Opening camera..." });

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: deviceId },
          },
          audio: false,
        });

        videoRef.current.srcObject = stream;
        setCameraStatus({ msg: t("Camera opened successfully"), color: "green", key: "Camera opened successfully" });
        return true;
      } catch (err) {
        console.error("Failed to open selected camera:", err);
        setCameraStatus({
          msg: t("Trying to open any available camera..."),
          color: "blue",
          key: "Trying to open any available camera...",
        });

        try {
          const fallbackStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
          videoRef.current.srcObject = fallbackStream;
          setCameraStatus({
            msg: t("Default camera opened (selected unavailable)"),
            color: "green",
            key: "Default camera opened (selected unavailable)",
          });
          return true;
        } catch (fallbackErr) {
          console.error("Error opening fallback camera:", fallbackErr);
          setCameraStatus({
            msg: t("Camera open failed: {message}", { message: fallbackErr.message }),
            color: "red",
            key: "Camera open failed: {message}",
          });
          return false;
        }
      }
    },
    [videoRef, t]
  );

  const closeCamera = useCallback(() => {
    if (videoRef.current && videoRef.current.srcObject) {
      videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setCameraStatus({ msg: "", color: "inherit" });
  }, [videoRef]);

  return { cameras, getCameras, openCamera, closeCamera, cameraStatus };
};
