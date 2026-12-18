import { createContext } from "react";

export const PlayerRatingsContext = createContext<Record<string, number>>({});
