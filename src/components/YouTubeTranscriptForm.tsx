import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";

const schema = z.object({
  youtubeUrl: z
    .string()
    .min(1, { message: "YouTube URL is required" })
    .url({ message: "Please enter a valid URL" })
    .refine(
      (url) => {
        const youtubeRegex = /^(https?:\/\/)?(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)/;
        return youtubeRegex.test(url);
      },
      { message: "Please enter a valid YouTube URL" }
    ),
});

type FormData = z.infer<typeof schema>;

interface YouTubeTranscriptFormProps {
  onSubmit: (data: FormData) => void;
  isLoading?: boolean;
}

export function YouTubeTranscriptForm({ onSubmit, isLoading = false }: YouTubeTranscriptFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
  });

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div>
        <label
          htmlFor="youtubeUrl"
          className="mb-1 block text-sm font-medium text-gray-700"
        >
          YouTube Video URL
        </label>
        <input
          id="youtubeUrl"
          type="url"
          placeholder="https://www.youtube.com/watch?v=..."
          {...register("youtubeUrl")}
          className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        {errors.youtubeUrl && (
          <p className="mt-1 text-sm text-red-600">{errors.youtubeUrl.message}</p>
        )}
      </div>
      <button
        type="submit"
        disabled={isLoading}
        className="w-full rounded-md bg-blue-600 py-2 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
      >
        {isLoading ? "Generating Transcript..." : "Generate Transcript"}
      </button>
    </form>
  );
}
