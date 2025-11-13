export enum Color {
  BLACK = "black",
  DARK_BLUE = "dark_blue",
  DARK_GREEN = "dark_green",
  DARK_AQUA = "dark_aqua",
  DARK_RED = "dark_red",
  DARK_PURPLE = "dark_purple",
  GOLD = "gold",
  GRAY = "gray",
  DARK_GRAY = "dark_gray",
  BLUE = "blue",
  GREEN = "green",
  AQUA = "aqua",
  RED = "red",
  LIGHT_PURPLE = "light_purple",
  YELLOW = "yellow",
  WHITE = "white",
}

interface TellrawStyles {
  bold?: boolean;
  italic?: boolean;
  strikethrough?: boolean;
  underline?: boolean;
  obfuscated?: boolean;
  color?: Color | `#${string}`;
  clickEvent?: ClickEvent;
}

interface RunCommandClickEvent {
  action: "run_command";
  value: string;
}

type ClickEvent = RunCommandClickEvent;

export interface TellrawPlainTextComponent extends TellrawStyles {
  text: string;
}

export type TellrawPlainText = TellrawPlainTextComponent | string;

export interface TellrawSelectorComponent extends TellrawStyles {
  selector: string;
}

export type TellrawComponent = TellrawPlainText | TellrawSelectorComponent;

function parseTextFormatting(text: string) {
  const markers = new Set(["_", "*", "-", "~", "#"]);
  const stack: { marker: string }[] = [];
  const result: TellrawComponent[] = [];

  let buf = "",
    i = 0;

  const flush = () => {
    if (buf.length === 0) return;
    const state: TellrawStyles = {};
    for (const s of stack) {
      switch (s.marker) {
        case "_":
          state.underline = true;
          break;
        case "*":
          state.bold = true;
          break;
        case "-":
          state.strikethrough = true;
          break;
        case "~":
          state.obfuscated = true;
          break;
        case "#":
          state.italic = true;
          break;
      }
    }
    result.push({ text: buf, ...state });
    buf = "";
  };

  const placeMarker = () => {
    const ch = text[i];
    if (!markers.has(ch) || text[i - 1] === "\\") return false;

    if (stack.length > 0 && stack.at(-1)!.marker === ch) {
      if (text[i + 1] !== " " && text[i + 1] != null) return false;
      flush();
      stack.pop();
    } else {
      if (text[i - 1] !== " " && text[i - 1] != null) return false;
      flush();
      stack.push({ marker: ch });
    }

    i++;
    return true;
  };

  while (i < text.length) {
    if (placeMarker()) continue;
    buf += text[i++];
  }

  flush();
  return result;
}

export function tellraw(
  speaker: TellrawPlainText | TellrawSelectorComponent,
  text: string
) {
  const parts = parseTextFormatting(text);
  parts.unshift("<", speaker, "> ");
  return `tellraw @s ${JSON.stringify(parts)}`;
}
