import { useState } from "react";
import type { Attachment } from "../../agent/transcript";
import { Icon } from "./icons";
import { Pressable } from "./Pressable";

export function AttachmentTile({ file, onRemove, removeLabel }: { file: Attachment; onRemove?: () => void; removeLabel?: string }) {
  const [failed, setFailed] = useState(false);
  const extension = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toUpperCase() : "FILE";
  const showPreview = !!file.preview && !failed;
  return (
    <div className="tile" title={file.name}>
      {showPreview && file.kind === "image" && <img className="tile-media" src={file.preview!} onError={() => setFailed(true)} />}
      {showPreview && file.kind === "video" && (
        <>
          <video className="tile-media" src={`${file.preview}#t=0.1`} muted playsInline preload="metadata" onError={() => setFailed(true)} />
          <span className="tile-badge">
            <Icon name="play" size={10} />
          </span>
        </>
      )}
      {!showPreview && <span className="tile-extension">{extension}</span>}
      {onRemove && (
        <Pressable className="tile-remove" label={removeLabel} onPress={onRemove}>
          <Icon name="close" size={10} />
        </Pressable>
      )}
    </div>
  );
}
