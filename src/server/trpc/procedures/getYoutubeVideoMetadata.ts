import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { google } from "googleapis";
import { baseProcedure } from "~/server/trpc/main";
import { env } from "~/server/env";

function extractVideoId(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\n?#]+)/,
    /youtube\.com\/watch\?.*v=([^&\n?#]+)/,
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }

  return null;
}

export const getYoutubeVideoMetadata = baseProcedure
  .input(z.object({ youtubeUrl: z.string().url() }))
  .query(async ({ input }) => {
    // Extract video ID from YouTube URL
    const videoId = extractVideoId(input.youtubeUrl);
    if (!videoId) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Invalid YouTube URL. Please provide a valid YouTube video URL.",
      });
    }

    // Validate API key availability
    if (!env.YOUTUBE_API_KEY) {
      console.error("YouTube API key is not configured");
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "YouTube API is not properly configured. Please contact support.",
      });
    }

    console.log(`Fetching metadata for video ID: ${videoId}`);

    try {
      // Initialize YouTube Data API client
      const youtube = google.youtube({
        version: "v3",
        auth: env.YOUTUBE_API_KEY,
      });

      console.log("Making request to YouTube Data API...");

      // Fetch video details
      const response = await youtube.videos.list({
        part: ["snippet", "status"],
        id: [videoId],
      });

      console.log(`YouTube API response received. Items count: ${response.data.items?.length || 0}`);

      const video = response.data.items?.[0];
      if (!video) {
        console.log(`Video not found for ID: ${videoId}`);
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Video not found. Please check the URL and try again.",
        });
      }

      // Check video privacy status
      const privacyStatus = video.status?.privacyStatus;
      console.log(`Video privacy status: ${privacyStatus}`);
      
      if (privacyStatus !== "public") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "This video is not publicly available. Only public videos can be processed.",
        });
      }

      const title = video.snippet?.title;
      const thumbnail = video.snippet?.thumbnails?.maxresdefault?.url || 
                       video.snippet?.thumbnails?.high?.url ||
                       video.snippet?.thumbnails?.medium?.url ||
                       video.snippet?.thumbnails?.default?.url;

      if (!title) {
        console.error("Video title not available");
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Unable to retrieve video title.",
        });
      }

      if (!thumbnail) {
        console.error("Video thumbnail not available");
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Unable to retrieve video thumbnail.",
        });
      }

      console.log(`Successfully fetched metadata for video: ${title}`);

      return {
        videoTitle: title,
        videoThumbnail: thumbnail,
        videoId,
      };
    } catch (error) {
      if (error instanceof TRPCError) {
        throw error;
      }

      console.error("YouTube API error details:", error);

      // Handle specific Google API errors
      if (error && typeof error === 'object' && 'code' in error) {
        const googleError = error as any;
        
        if (googleError.code === 403) {
          console.error("YouTube API quota exceeded or invalid API key");
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "YouTube API access denied. The API key may be invalid or quota exceeded.",
          });
        }
        
        if (googleError.code === 400) {
          console.error("Bad request to YouTube API");
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invalid request to YouTube API. Please check the video URL.",
          });
        }
        
        if (googleError.code === 404) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Video not found or has been removed.",
          });
        }
      }

      // Handle network errors
      if (error && typeof error === 'object' && 'message' in error) {
        const errorMessage = (error as Error).message;
        if (errorMessage.includes('ENOTFOUND') || errorMessage.includes('ECONNREFUSED')) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Network error: Unable to connect to YouTube API. Please try again later.",
          });
        }
      }

      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Failed to fetch video information. Please try again later.",
      });
    }
  });
