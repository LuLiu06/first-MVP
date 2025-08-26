import {
  createCallerFactory,
  createTRPCRouter,
  baseProcedure,
} from "~/server/trpc/main";
import { getYoutubeVideoMetadata } from "~/server/trpc/procedures/getYoutubeVideoMetadata";
import { getYoutubeSubtitles } from "~/server/trpc/procedures/getYoutubeSubtitles";

export const appRouter = createTRPCRouter({
  getYoutubeVideoMetadata,
  getYoutubeSubtitles,
  // when we add a real procedure, remove this placeholder
  placeholderProcedure: baseProcedure.query(() => {
    return "placeholder";
  }),
});

export type AppRouter = typeof appRouter;

export const createCaller = createCallerFactory(appRouter);
