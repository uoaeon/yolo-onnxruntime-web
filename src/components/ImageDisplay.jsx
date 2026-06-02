import React, { memo } from "react";

const ImageDisplay = memo(function ImageDisplay({
  cameraRef,
  imgRef,
  overlayRef,
  imgSrc,
  onCameraLoad,
  onImageLoad,
  activeFeature,
}) {
  return (
    <div className="preview-area">
      {/* Media content */}
      <div className="preview-media" hidden={activeFeature === null}>
        <video
          className="preview-video"
          ref={cameraRef}
          onLoadedMetadata={onCameraLoad}
          hidden={activeFeature !== "camera"}
          autoPlay
          playsInline
          muted
        />
        <img
          id="img"
          ref={imgRef}
          src={imgSrc}
          onLoad={onImageLoad}
          hidden={activeFeature !== "image"}
          className="preview-video"
          alt="Source"
        />
        <canvas
          ref={overlayRef}
          hidden={activeFeature === null}
          className="preview-overlay"
        ></canvas>
      </div>
    </div>
  );
});

export default ImageDisplay;
