import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { baseProcedure } from "~/server/trpc/main";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import { tmpdir } from "os";
import { env } from "~/server/env";
import FormData from "form-data";

const execAsync = promisify(exec);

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

function convertSrtToTxt(srtContent: string): string {
  // Split by double newlines to get subtitle blocks
  const blocks = srtContent.split('\n\n');
  const textLines: string[] = [];
  
  for (const block of blocks) {
    const lines = block.trim().split('\n');
    if (lines.length >= 3) {
      // Skip the sequence number (line 0) and timestamp (line 1)
      // Take the subtitle text (lines 2+)
      const text = lines.slice(2).join(' ').trim();
      if (text) {
        textLines.push(text);
      }
    }
  }
  
  return textLines.join('\n');
}

async function getSubtitlesWithYtDlp(videoId: string): Promise<{ srtContent: string; txtContent: string } | null> {
  const tempDir = tmpdir();
  const outputTemplate = path.join(tempDir, `youtube_${videoId}_%(ext)s`);
  
  try {
    console.log(`Attempting to list subtitles for video ${videoId}...`);
    
    // First, try to list subtitles with additional options to avoid bot detection
    const listCommand = `yt-dlp --list-subs --write-auto-subs --user-agent "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" "https://www.youtube.com/watch?v=${videoId}"`;
    
    let listOutput: string;
    try {
      const { stdout } = await execAsync(listCommand, { timeout: 30000 });
      listOutput = stdout;
    } catch (error: any) {
      console.error(`yt-dlp list command failed:`, error.message);
      if (error.message.includes('Sign in to confirm') || error.message.includes('bot')) {
        console.log('YouTube bot detection encountered, skipping yt-dlp method');
        return null;
      }
      throw error;
    }
    
    // Check if subtitles are available
    if (listOutput.includes('no subtitles') || listOutput.includes('No automatic captions') || listOutput.includes('Available subtitles') === false) {
      console.log('No subtitles found via yt-dlp');
      return null;
    }

    console.log(`Subtitles available, attempting to download for video ${videoId}...`);

    // Download subtitles in SRT format with additional options
    const downloadCommand = `yt-dlp --write-auto-subs --convert-subs srt --skip-download --user-agent "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" -o "${outputTemplate}" "https://www.youtube.com/watch?v=${videoId}"`;
    
    try {
      await execAsync(downloadCommand, { timeout: 60000 });
    } catch (error: any) {
      console.error(`yt-dlp download command failed:`, error.message);
      if (error.message.includes('Sign in to confirm') || error.message.includes('bot')) {
        console.log('YouTube bot detection encountered during download, skipping yt-dlp method');
        return null;
      }
      throw error;
    }

    // Find the generated SRT file
    const possibleFiles = [
      `youtube_${videoId}_en.srt`,
      `youtube_${videoId}.en.srt`,
      `youtube_${videoId}.srt`,
      `youtube_${videoId}_a.en.srt`,
      `youtube_${videoId}.a.en.srt`
    ];

    let srtContent = '';
    for (const fileName of possibleFiles) {
      const filePath = path.join(tempDir, fileName);
      if (fs.existsSync(filePath)) {
        console.log(`Found subtitle file: ${fileName}`);
        srtContent = fs.readFileSync(filePath, 'utf-8');
        fs.unlinkSync(filePath); // Clean up
        break;
      }
    }

    if (!srtContent) {
      console.log('No subtitle files found after download');
      return null;
    }

    const txtContent = convertSrtToTxt(srtContent);
    console.log(`Successfully extracted ${txtContent.length} characters of subtitle text`);
    
    return { srtContent, txtContent };

  } catch (error: any) {
    console.error('yt-dlp subtitle extraction failed:', error.message);
    return null;
  }
}

async function getTranscriptWithWhisper(videoId: string): Promise<{ srtContent: string; txtContent: string }> {
  const tempDir = tmpdir();
  const audioFile = path.join(tempDir, `youtube_${videoId}.mp3`);
  
  // Validate OpenAI API key
  if (!env.OPENAI_API_KEY) {
    throw new Error('OpenAI API key is not configured');
  }
  
  try {
    console.log(`Attempting to download audio for video ${videoId}...`);
    
    // Download audio using yt-dlp with additional options to avoid bot detection
    const downloadCommand = `yt-dlp -x --audio-format mp3 --user-agent "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" -o "${audioFile.replace('.mp3', '.%(ext)s')}" "https://www.youtube.com/watch?v=${videoId}"`;
    
    try {
      await execAsync(downloadCommand, { timeout: 300000 }); // 5 minutes timeout
    } catch (error: any) {
      console.error(`Audio download failed:`, error.message);
      if (error.message.includes('Sign in to confirm') || error.message.includes('bot')) {
        throw new Error('YouTube bot detection encountered. Unable to download audio for transcription.');
      }
      throw new Error(`Failed to download audio: ${error.message}`);
    }

    // Check if audio file was created
    if (!fs.existsSync(audioFile)) {
      throw new Error('Audio file was not created after download');
    }

    const stats = fs.statSync(audioFile);
    console.log(`Audio file downloaded: ${stats.size} bytes`);

    // Check file size limit (OpenAI Whisper has a 25MB limit)
    const maxSize = 25 * 1024 * 1024; // 25MB
    if (stats.size > maxSize) {
      fs.unlinkSync(audioFile); // Clean up
      throw new Error('Audio file is too large for transcription (>25MB)');
    }

    // Read audio file
    const audioBuffer = fs.readFileSync(audioFile);
    
    // Clean up audio file
    fs.unlinkSync(audioFile);

    console.log('Sending audio to OpenAI Whisper API...');

    // Use OpenAI Whisper API with proper Node.js FormData
    const formData = new FormData();
    
    formData.append('file', audioBuffer, {
      filename: 'audio.mp3',
      contentType: 'audio/mp3',
    });
    formData.append('model', 'whisper-1');
    formData.append('response_format', 'verbose_json');
    formData.append('language', 'en'); // Assume English, could be made configurable

    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
        ...formData.getHeaders(),
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Whisper API error: ${response.status} ${response.statusText}`, errorText);
      throw new Error(`Whisper API error: ${response.status} ${response.statusText}`);
    }

    const transcription = await response.json();
    console.log(`Whisper transcription completed. Text length: ${transcription.text?.length || 0} characters`);
    
    // Convert Whisper response to SRT and TXT
    const srtContent = convertWhisperToSrt(transcription);
    const txtContent = transcription.text || '';

    return { srtContent, txtContent };

  } catch (error: any) {
    console.error('Whisper transcription failed:', error.message);
    
    // Clean up audio file if it exists
    if (fs.existsSync(audioFile)) {
      fs.unlinkSync(audioFile);
    }
    
    throw new Error(`Failed to transcribe audio: ${error.message}`);
  }
}

function convertWhisperToSrt(transcription: any): string {
  if (!transcription.segments || !Array.isArray(transcription.segments)) {
    // If no segments, create a simple SRT from the full text
    return `1\n00:00:00,000 --> 00:00:10,000\n${transcription.text || ''}\n`;
  }

  let srtContent = '';
  
  transcription.segments.forEach((segment: any, index: number) => {
    const startTime = formatTimeForSrt(segment.start || 0);
    const endTime = formatTimeForSrt(segment.end || segment.start + 5);
    const text = segment.text || '';

    srtContent += `${index + 1}\n`;
    srtContent += `${startTime} --> ${endTime}\n`;
    srtContent += `${text.trim()}\n\n`;
  });

  return srtContent.trim();
}

function formatTimeForSrt(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const milliseconds = Math.floor((seconds % 1) * 1000);
  
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${milliseconds.toString().padStart(3, '0')}`;
}

export const getYoutubeSubtitles = baseProcedure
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

    console.log(`Starting transcript extraction for video ${videoId}`);

    try {
      // First, try to get subtitles using yt-dlp
      console.log(`Attempting to extract subtitles for video ${videoId} using yt-dlp...`);
      const subtitleResult = await getSubtitlesWithYtDlp(videoId);
      
      if (subtitleResult) {
        console.log(`Successfully extracted subtitles using yt-dlp for video ${videoId}`);
        return {
          srtContent: subtitleResult.srtContent,
          txtContent: subtitleResult.txtContent,
          hasSubtitles: true,
          method: 'yt-dlp' as const,
        };
      }

      // If no subtitles found, fall back to Whisper transcription
      console.log(`No subtitles found for video ${videoId}, falling back to Whisper transcription...`);
      const whisperResult = await getTranscriptWithWhisper(videoId);
      
      console.log(`Successfully transcribed audio using Whisper for video ${videoId}`);
      return {
        srtContent: whisperResult.srtContent,
        txtContent: whisperResult.txtContent,
        hasSubtitles: true,
        method: 'whisper' as const,
      };

    } catch (error: any) {
      console.error("YouTube transcript extraction error:", error.message);

      if (error instanceof TRPCError) {
        throw error;
      }

      // Handle different types of errors with more specific messages
      const errorMessage = error.message || 'Unknown error occurred';
      
      if (errorMessage.includes('YouTube bot detection')) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "YouTube has blocked access due to bot detection. This is a temporary issue that affects automated tools. Please try again later or use a different video.",
        });
      }
      
      if (errorMessage.includes('OpenAI API key is not configured')) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Transcription service is not properly configured. Please contact support.",
        });
      }
      
      if (errorMessage.includes('Whisper API error')) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to transcribe video audio using AI service. This could be due to API limits or service issues. Please try again later.",
        });
      }
      
      if (errorMessage.includes('Audio file is too large')) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Video is too long for transcription. Please use a shorter video (under 25MB audio).",
        });
      }
      
      if (errorMessage.includes('Failed to download audio')) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Unable to download video audio. The video may be private, restricted, or unavailable.",
        });
      }

      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Failed to extract transcript. This may be due to YouTube's bot detection or temporary service issues. Please try again later.",
      });
    }
  });
