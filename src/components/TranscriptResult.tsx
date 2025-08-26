interface TranscriptResultProps {
  videoTitle: string;
  videoThumbnail: string;
  transcript: string;
  method?: 'yt-dlp' | 'whisper';
}

export function TranscriptResult({ videoTitle, videoThumbnail, transcript, method }: TranscriptResultProps) {
  const getMethodInfo = () => {
    if (method === 'yt-dlp') {
      return {
        text: "Extracted from existing subtitles",
        color: "text-green-600",
        bgColor: "bg-green-50",
        icon: "📝"
      };
    } else if (method === 'whisper') {
      return {
        text: "Generated using AI transcription",
        color: "text-blue-600",
        bgColor: "bg-blue-50",
        icon: "🤖"
      };
    }
    return null;
  };

  const methodInfo = getMethodInfo();

  return (
    <div className="space-y-4">
      {/* Video Info */}
      <div className="flex items-start space-x-4 p-4 bg-gray-50 rounded-lg">
        <img
          src={videoThumbnail}
          alt={videoTitle}
          className="w-32 h-20 object-cover rounded-md flex-shrink-0"
        />
        <div className="flex-1 min-w-0">
          <h3 className="text-lg font-semibold text-gray-900 line-clamp-2">
            {videoTitle}
          </h3>
          {methodInfo && (
            <div className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium mt-2 ${methodInfo.color} ${methodInfo.bgColor}`}>
              <span className="mr-1">{methodInfo.icon}</span>
              {methodInfo.text}
            </div>
          )}
        </div>
      </div>

      {/* Transcript */}
      <div className="space-y-2">
        <h4 className="text-md font-medium text-gray-900">Transcript</h4>
        <div className="max-h-96 overflow-y-auto bg-white border border-gray-200 rounded-md p-4">
          <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">
            {transcript}
          </p>
        </div>
      </div>
    </div>
  );
}
