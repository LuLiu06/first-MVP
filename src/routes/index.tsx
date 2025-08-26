import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTRPCClient } from "~/trpc/react";
import toast from "react-hot-toast";
import { YouTubeTranscriptForm } from "~/components/YouTubeTranscriptForm";
import { TranscriptResult } from "~/components/TranscriptResult";
import { DownloadDropdown } from "~/components/DownloadDropdown";

export const Route = createFileRoute("/")({
  component: Home,
});

interface TranscriptData {
  videoTitle: string;
  videoThumbnail: string;
  transcript: string;
  srtContent: string;
  txtContent: string;
  method?: 'yt-dlp' | 'whisper';
}

function Home() {
  const [isLoading, setIsLoading] = useState(false);
  const [transcriptData, setTranscriptData] = useState<TranscriptData | null>(null);
  const trpcClient = useTRPCClient();

  const handleSubmit = async (data: { youtubeUrl: string }) => {
    setIsLoading(true);
    setTranscriptData(null);
    
    try {
      // Show initial loading message
      toast.loading("Fetching video metadata...", { id: 'transcript-process' });
      
      // Fetch video metadata from YouTube Data API
      const metadataResult = await trpcClient.getYoutubeVideoMetadata.query({
        youtubeUrl: data.youtubeUrl,
      });
      
      toast.loading("Extracting transcript (trying subtitles first, then audio transcription if needed)...", { id: 'transcript-process' });
      
      // Fetch transcript using the hybrid approach
      const subtitlesResult = await trpcClient.getYoutubeSubtitles.query({
        youtubeUrl: data.youtubeUrl,
      });
      
      const result: TranscriptData = {
        videoTitle: metadataResult.videoTitle,
        videoThumbnail: metadataResult.videoThumbnail,
        transcript: subtitlesResult.txtContent,
        srtContent: subtitlesResult.srtContent,
        txtContent: subtitlesResult.txtContent,
        method: subtitlesResult.method,
      };
      
      setTranscriptData(result);
      
      // Show success message based on method used
      const methodMessage = subtitlesResult.method === 'yt-dlp' 
        ? "Transcript extracted from existing subtitles!"
        : "Transcript generated using AI transcription!";
      
      toast.success(methodMessage, { id: 'transcript-process' });
      
    } catch (error: any) {
      const errorMessage = error?.message || "Failed to extract transcript. Please try again.";
      toast.error(errorMessage, { id: 'transcript-process' });
      console.error("Error extracting transcript:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadSrt = () => {
    if (!transcriptData || !transcriptData.srtContent) {
      toast.error("No SRT content available for download.");
      return;
    }
    
    const blob = new Blob([transcriptData.srtContent], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${transcriptData.videoTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.srt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    toast.success("SRT file downloaded!");
  };

  const handleDownloadTxt = () => {
    if (!transcriptData || !transcriptData.txtContent) {
      toast.error("No text content available for download.");
      return;
    }
    
    const blob = new Blob([transcriptData.txtContent], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${transcriptData.videoTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    toast.success("TXT file downloaded!");
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            YouTube Transcript Generator
          </h1>
          <p className="text-gray-600">
            Convert YouTube videos into text transcripts quickly and easily
          </p>
        </div>

        <div className="bg-white rounded-lg shadow-md p-6 mb-8">
          <YouTubeTranscriptForm onSubmit={handleSubmit} isLoading={isLoading} />
        </div>

        {transcriptData && (
          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-semibold text-gray-900">Results</h2>
              <DownloadDropdown
                onDownloadSrt={handleDownloadSrt}
                onDownloadTxt={handleDownloadTxt}
                disabled={isLoading}
              />
            </div>
            
            <TranscriptResult
              videoTitle={transcriptData.videoTitle}
              videoThumbnail={transcriptData.videoThumbnail}
              transcript={transcriptData.transcript}
              method={transcriptData.method}
            />
          </div>
        )}
      </div>
    </div>
  );
}
