import { readFile, writeFile } from "fs";
import { Node, Parser, ParserNode } from "./parser";
import { Tokenizer } from "./tokenizer";
import { generateDialog } from "./generator";

export enum SpeakerType {
  REFERENCE = "ref",
  STRING = "str",
}

export const tokenizer = new Tokenizer([
  { matcher: /[ \t\r\n]+/ },
  { matcher: /"([^"\r\n]+)"/, type: "string", value: (m) => m[1] },
  { matcher: /'([^'\r\n]+)'/, type: "string", value: (m) => m[1] },
  {
    matcher: /-?[0-9]+\.?[0-9]*(?![a-zA-Z$_])/,
    type: "number",
    value: (m) => Number(m[0]),
  },
  { matcher: /{/, type: "{" },
  { matcher: /}/, type: "}" },
  { matcher: /->/, type: "->" },
  { matcher: /run/, type: "run" },
  { matcher: /line/, type: "line" },
  { matcher: /choice/, type: "choice" },
  { matcher: /speaker/, type: "speaker" },
  { matcher: /npc/, type: "npc" },
  { matcher: /exit/, type: "exit" },
  { matcher: /quest/, type: "quest" },
  { matcher: /if/, type: "if" },
  {
    matcher: /[a-zA-Z$_][a-zA-Z0-9$_]*/,
    type: "identifier",
    value: (m) => m[0],
  },
] as const);

export const parser = new Parser(tokenizer, {
  npc: ({ expect, parse, consume }) => {
    const npc = expect("string", "Expected npc name").value! as string;
    const body = parse(consume());
    return { type: "npc", npc, body } as const;
  },
  "{": ({ expect, consume, parse, peek }) => {
    const nodes: Node[] = [];

    let t;
    while (!((t = peek())?.type === "}")) {
      if (!t) throw new Error(`Unexpected EOF`);
      nodes.push(parse(consume()));
    }
    expect("}", "Expected closing }");

    return { type: "block", nodes } as const;
  },
  choice: ({ expect, peek, parse, consume }) => {
    expect("{", "Expected { after choice");
    const options = [];
    while (!(peek()?.type === "}")) {
      const q = expect("string", "Expected option string in choice");
      expect("->", "Expected -> after choice option");
      const block = parse(consume());
      options.push({ text: q.value!, block });
    }
    expect("}", "Expected closing }");
    return { type: "choice", options } as const;
  },
  line: ({ expect, peek, consume }) => {
    const text = expect("string").value!;
    let delay: number | undefined;
    if (peek()?.type === "identifier" && peek().value === "delay") {
      consume();
      delay = expect("number").value!;
    }
    return { type: "line", text, delay } as const;
  },
  run: ({ expect }) => {
    const command = expect("string").value!;
    return { type: "run", command } as const;
  },
  speaker: ({ consume }) => {
    const s = consume();
    if (!s) throw new Error("Expected speaker argument");
    let speaker: string, speakerType;
    if (
      s.type === "identifier" &&
      (s.value === "npc" || s.value === "player")
    ) {
      speaker = s.value;
      speakerType = SpeakerType.REFERENCE;
    } else if (s.type === "string") {
      speaker = s.value;
      speakerType = SpeakerType.STRING;
    } else throw new Error("Invalid speaker argument");
    return { type: "speaker", speaker, speakerType } as const;
  },
  quest: ({ expect, parse, consume, peek }) => {
    const quest = expect("string", "Expected quest id").value! as string;
    let criteria: string | undefined;
    if (peek()?.type === "identifier" && peek().value === "criteria") {
      consume();
      criteria = expect("string", "Expected criteria id").value! as string;
    }
    const value = expect("identifier", "Expected boolean value").value!;
    if (value !== "true" && value !== "false")
      throw new Error("Expected boolean value");
    const body = parse(consume());

    let condition = `entity @s[advancements={${quest}=`;
    if (criteria) condition += `{${criteria}=${value}}}]`;
    else condition += `${value}}]`;

    return {
      type: "if_statement",
      body,
      condition,
      shouldReturn: true,
    } as const;
  },
  if: ({ expect, parse, consume, peek }) => {
    const condition = expect("string", "Expected condition string")
      .value! as string;
    let shouldReturn = false;
    if (peek()?.type === "identifier" && peek().value === "return") {
      consume();
      shouldReturn = true;
    }
    const body = parse(consume());
    return { type: "if_statement", condition, body, shouldReturn } as const;
  },
  exit: { type: "exit" } as const,
});

readFile("./test.dialog", "utf-8", (err, data) => {
  if (err) throw err;
  const ast = parser.parse(data);
  writeFile(
    "./test.dialog.json",
    JSON.stringify(ast, null, 2),
    "utf-8",
    (err) => {
      if (err) throw err;
    }
  );

  generateDialog(ast, {
    namespace: "test",
    outdir: "./test",
  });
});
