import React from "react";

export default function Loading() {
  return (
    <div className="relative w-full min-h-[60vh] flex items-center justify-center py-12 px-4 select-none">
      <div className="flex flex-col items-center justify-center">
        <img
          src="/images/ai-gifs/loading-n-light.gif"
          alt="MyNotes"
          className="w-28 h-28 sm:w-32 sm:h-32 md:w-36 md:h-36 object-contain dark:hidden select-none mix-blend-multiply"
        />
        <img
          src="/images/ai-gifs/loading-n-dark.gif"
          alt="MyNotes"
          className="w-28 h-28 sm:w-32 sm:h-32 md:w-36 md:h-36 object-contain hidden dark:block select-none mix-blend-screen"
        />
      </div>
    </div>
  );
}

