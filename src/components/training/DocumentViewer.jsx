import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { FileText, Download, Clock, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

function dataUrlToBlob(dataUrl) {
  const [meta, base64] = String(dataUrl).split(",");
  const mime = /data:([^;]+)/i.exec(meta)?.[1] || "application/octet-stream";
  const binary = atob(base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function documentKind(url) {
  const value = String(url || "");
  const mime = (/^data:([^;,]+)/i.exec(value)?.[1] || "").toLowerCase();
  const path = value.toLowerCase().split("?")[0];
  if (mime.includes("pdf") || path.endsWith(".pdf")) return "pdf";
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/.test(path)) return "image";
  if (mime.includes("presentation") || mime.includes("powerpoint") || /\.(ppt|pptx)$/.test(path)) return "ppt";
  if (mime.includes("word") || /\.(doc|docx)$/.test(path)) return "doc";
  return "other";
}

export default function DocumentViewer({ documentUrl, onComplete, requiredMinutes = 0 }) {
  const [timeSpent, setTimeSpent] = useState(0);
  const [canComplete, setCanComplete] = useState(requiredMinutes === 0);
  const [blobUrl, setBlobUrl] = useState("");

  const kind = documentKind(documentUrl);
  const isInlineFile = String(documentUrl || "").startsWith("data:");
  const isWebUrl = /^https?:\/\//i.test(String(documentUrl || ""));
  const canPreviewInline = kind === "pdf" || kind === "image";
  const officeViewerUrl = isWebUrl && kind === "ppt"
    ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(documentUrl)}`
    : isWebUrl && kind === "doc"
      ? `https://docs.google.com/viewer?url=${encodeURIComponent(documentUrl)}&embedded=true`
      : "";
  const previewUrl = blobUrl || (isWebUrl ? documentUrl : "");
  const downloadName = kind === "pdf" ? "training-document.pdf"
    : kind === "ppt" ? "training-slides.pptx"
      : kind === "doc" ? "training-document.docx"
        : kind === "image" ? "training-image" : "training-document";

  // Browsers refuse to render data: URLs inside a frame, so the inline file is
  // turned into a temporary local URL for the preview.
  useEffect(() => {
    if (!isInlineFile || !canPreviewInline) {
      setBlobUrl("");
      return undefined;
    }
    let url = "";
    try {
      url = URL.createObjectURL(dataUrlToBlob(documentUrl));
      setBlobUrl(url);
    } catch {
      setBlobUrl("");
    }
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [documentUrl, isInlineFile, canPreviewInline]);

  useEffect(() => {
    if (requiredMinutes === 0) {
      setCanComplete(true);
      return undefined;
    }

    const interval = setInterval(() => {
      setTimeSpent(prev => {
        const newTime = prev + 1;
        if (newTime >= requiredMinutes * 60) {
          setCanComplete(true);
        }
        return newTime;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [requiredMinutes]);

  const handleComplete = () => {
    if (canComplete && onComplete) {
      onComplete();
    }
  };

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const headerLabel = kind === "ppt" ? "Training Slideshow" : "Training Document";

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden border-2 border-[#294159] bg-[#0d1a2a]">
        <div className="flex items-center justify-between gap-3 border-b border-[#294159] bg-[#0b1928] p-4">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-300" />
            <span className="font-semibold text-white">{headerLabel}</span>
          </div>
          {documentUrl && (
            <a href={documentUrl} download={downloadName} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm" className="border-slate-500 text-slate-100 hover:bg-slate-700">
                <Download className="w-4 h-4 mr-2" />
                Download
              </Button>
            </a>
          )}
        </div>

        <div className="relative bg-white" style={{ height: '70vh' }}>
          {canPreviewInline && previewUrl ? (
            kind === "pdf" ? (
              <iframe
                src={previewUrl}
                className="w-full h-full border-0"
                title="Training Document"
                style={{ minHeight: '600px' }}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center overflow-auto bg-[#0d1a2a]">
                <img src={previewUrl} alt="Training document page" className="max-h-full max-w-full object-contain" />
              </div>
            )
          ) : officeViewerUrl ? (
            <iframe
              src={officeViewerUrl}
              className="w-full h-full border-0 bg-white"
              title="Training Document"
              style={{ minHeight: '600px', backgroundColor: 'white' }}
              allow="fullscreen"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#0d1a2a] p-6 text-center">
              <AlertTriangle className="h-10 w-10 text-amber-300" />
              <p className="text-sm font-semibold text-white">
                {documentUrl ? "This file opens in its own app" : "No document was attached to this course"}
              </p>
              <p className="max-w-sm text-xs text-slate-300">
                {documentUrl
                  ? "Word documents and slide decks can't be shown inside Pathfinder. Download the file to review it, then mark this step complete."
                  : "Contact your trainer to have the course material uploaded."}
              </p>
              {documentUrl && (
                <a href={documentUrl} download={downloadName} target="_blank" rel="noopener noreferrer">
                  <Button size="sm" className="bg-blue-600 hover:bg-blue-500 text-white">
                    <Download className="w-4 h-4 mr-2" />
                    Download document
                  </Button>
                </a>
              )}
            </div>
          )}
        </div>
        {kind === "pdf" && previewUrl && (
          <div className="border-t border-[#294159] bg-[#0b1928] p-3">
            <p className="text-xs text-slate-300">
              If the document does not display on this device, use Download to open it.
            </p>
          </div>
        )}
      </Card>

      {canComplete ? (
        <div className="flex justify-center">
          <Button
            onClick={handleComplete}
            className="bg-green-600 hover:bg-green-700 px-8 py-6 text-lg"
            size="lg"
          >
            I've Reviewed This Document
          </Button>
        </div>
      ) : (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg">
          <div className="flex items-center justify-center gap-2 text-amber-900">
            <Clock className="w-5 h-5" />
            <span className="font-semibold">
              Continue reviewing document for {formatTime((requiredMinutes * 60) - timeSpent)} more to complete
            </span>
          </div>
        </div>
      )}

      {requiredMinutes > 0 && (
        <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-blue-600" />
              <span className="text-sm text-blue-900">
                <strong>Time Spent:</strong> {formatTime(timeSpent)} / {requiredMinutes} min required
              </span>
            </div>
            {!canComplete && (
              <span className="text-xs text-blue-700 font-medium">
                {Math.ceil(((requiredMinutes * 60) - timeSpent) / 60)} min remaining
              </span>
            )}
          </div>
        </div>
      )}

      <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
        <p className="text-sm text-blue-900">
          📖 <strong>Note:</strong> Please review the entire document before marking as complete.
          You can download it for offline reference using the button above.
        </p>
      </div>
    </div>
  );
}