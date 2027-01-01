import getUrlParam from "licia/getUrlParam";
import { WebGPURenderer } from "three/webgpu";
import "./ui/style.css";
import { initLanguage, locale, registerI18n } from "tinker-share/lib/i18n";
import { Game } from "./game/game";
import enUS from "./i18n/en-US.json";
import zhCN from "./i18n/zh-CN.json";
import { GameUI } from "./ui/gameUI";

registerI18n({ "en-US": enUS, "zh-CN": zhCN });

async function init() {
  await initLanguage();
  document.documentElement.lang = locale();

  const root = document.getElementById("game") as HTMLElement;
  const canvas = document.createElement("canvas");
  canvas.id = "stage";
  const uiContainer = document.createElement("div");
  uiContainer.className = "ui-root";
  root.append(canvas, uiContainer);

  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    forceWebGL: getUrlParam("renderer") === "webgl",
  });
  await renderer.init();

  const ui = new GameUI(uiContainer);
  const game = new Game(renderer, ui);
  game.start();
}

init();
