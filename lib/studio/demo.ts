import type { RoomProfile } from "./schema";
import { models, type ModelRunner } from "./vision";

export const demoRoom: RoomProfile = {
  room_type: "living_room", style: "contemporary", furniture_type: "sofa", furniture_colour: "olive_green",
  wall_colour: "warm_white", floor_colour: "light_beige", furniture_tone: "warm_wood", flooring: "tile_like",
  lighting: "bright", pattern_complexity: "low", visual_weight: "medium", colour_temperature: "warm",
  accent_colours: ["terracotta"], existing_rug: false,
};


export const demoModelRun: ModelRunner = async (model) => {
  if (models[model].kind !== "clef") return { answer: JSON.stringify(demoRoom), response: JSON.stringify(demoRoom) };
  const { accent_colours, existing_rug: _rug, ...profile } = demoRoom;
  const answers = Object.fromEntries(Object.entries({ ...profile, accent_primary: accent_colours[0] }).map(([key, value]) => {
    const choice = value ?? "unknown";
    return [key, { type: "choice", choice, confidence: 1, probabilities: { [choice]: 1 } }];
  }));
  return { answers: { ...answers, existing_rug: { type: "noul", noul: _rug ? 1 : 0 } } };
};
