import { join, resolve } from "path";
import { parser, SpeakerType } from ".";
import { ParserNode } from "./parser";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "fs";
import {
  Color,
  tellraw,
  TellrawComponent,
  TellrawPlainText,
  TellrawSelectorComponent,
} from "./tellraw";

interface GeneratorOptions {
  namespace: string;
  outdir: string;
  cleanDir?: boolean;
}

export type DialogNode = ParserNode<typeof parser>;

export type BlockNode = Extract<DialogNode, { type: "block" }>;

function sanitizeId(s: string) {
  return (
    s
      .replace(/\s+/g, "_")
      .replace(/[^A-Za-z0-9_]/g, "")
      .toLowerCase() || "npc"
  );
}

export function generateDialog(ast: DialogNode[], options: GeneratorOptions) {
  const namespace = options.namespace;
  const baseDir = resolve(options.outdir);

  for (const node of ast) {
    if (node.type !== "npc") continue;
    const npcId = sanitizeId(node.npc);
    const outDir = join(baseDir, namespace, "functions", "dialog", npcId);

    if (options.cleanDir ?? true) {
      if (existsSync(outDir)) {
        for (const f of readdirSync(outDir)) {
          const fp = join(outDir, f);
          if (statSync(fp).isFile()) unlinkSync(fp);
        }
      }
    }

    mkdirSync(outDir, { recursive: true });

    const ctx: GenerationContext = {
      namespace,
      npcName: node.npc,
      npcId,
      outDir,
      counter: -1,
    };

    const bodyBlock = wrapAsBlockNode(node.body as DialogNode);

    const startFn = generateBlock(bodyBlock, ctx, {
      speaker: node.npc,
      label: "",
    });

    writeFunc(outDir, "start", [
      `# entrypoint for ${node.npc}`,
      `function ${namespace}:dialog/${npcId}/${startFn}`,
    ]);

    console.log(`Generated dialog for ${node.npc} -> ${outDir}`);
  }
}

interface GenerationContext {
  namespace: string;
  npcName: string;
  npcId: string;
  outDir: string;
  counter: number;
}

function wrapAsBlockNode(node: DialogNode): BlockNode {
  if (node.type === "block") return node;
  return { type: "block", nodes: [node] };
}

function writeFunc(outDir: string, funcName: string, lines: string[]) {
  const file = join(outDir, `${funcName}.mcfunction`);
  writeFileSync(file, lines.join("\n"), "utf-8");
}

function generateBlock(
  block: BlockNode,
  ctx: GenerationContext,
  startState: {
    speaker: TellrawPlainText | TellrawSelectorComponent;
    label: string;
    appendLines?: string[];
  },
  forcedName?: string
) {
  let speaker = startState.speaker;
  const baseLabel = startState.label;

  function mk(...nameHints: string[]) {
    ctx.counter++;
    const parts = [`${ctx.counter}`];
    if (nameHints.length) parts.unshift(...nameHints.filter((s) => !!s));
    return parts.join("_");
  }

  const nodes = block.nodes as DialogNode[];

  if (nodes.length === 0) {
    const fn = mk(`${baseLabel}_empty`);
    const lines = ["# empty block"];
    if (startState.appendLines) {
      lines.push(...startState.appendLines);
      startState.appendLines.length = 0;
    }
    writeFunc(ctx.outDir, mk(baseLabel, "empty"), lines);
    return fn;
  }

  let curFnName = forcedName ?? mk(`${baseLabel}`);
  let curLines: string[] = [`# ${ctx.npcName} block ${baseLabel}`];

  function finalizeCurrent() {
    if (startState.appendLines) {
      curLines.push(...startState.appendLines);
      startState.appendLines.length = 0;
    }
    if (curLines.length === 0) curLines.push(`# end`);
    writeFunc(ctx.outDir, curFnName, curLines);
  }

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];

    if (node.type === "speaker") {
      if (node.speakerType === SpeakerType.STRING) speaker = node.speaker;
      else if (node.speaker === "npc") speaker = ctx.npcName;
      else if (node.speaker === "player") speaker = { selector: "@s" };
      continue;
    }

    if (node.type === "line") {
      const cmd = tellraw(speaker, node.text);
      curLines.push(cmd);

      if (node.delay && node.delay > 0 && i < nodes.length - 1) {
        const restBlock: BlockNode = {
          type: "block",
          nodes: nodes.slice(i + 1),
        };
        const restFnName = generateBlock(restBlock, ctx, {
          speaker,
          label: startState.label,
          appendLines: startState.appendLines,
        });
        curLines.push(
          `execute as @s run schedule function ${ctx.namespace}:dialog/${ctx.npcId}/${restFnName} ${node.delay}t`
        );
        finalizeCurrent();
        return curFnName;
      }

      continue;
    }

    if (node.type === "run") {
      curLines.push(node.command);
      continue;
    }

    if (node.type === "choice") {
      const optionFnNames: string[] = [];

      const optCtx = { ...ctx, counter: -1 };

      const optBaseLabel = [baseLabel, `${ctx.counter}`]
        .filter((s) => !!s)
        .join("_");

      const appendLines = [];
      if (i < nodes.length - 1) {
        const restBlock: BlockNode = {
          type: "block",
          nodes: nodes.slice(i + 1),
        };
        const restFnName = generateBlock(restBlock, ctx, {
          speaker,
          label: startState.label,
          appendLines: startState.appendLines,
        });
        appendLines.push(
          `function ${ctx.namespace}:dialog/${ctx.npcId}/${restFnName}`
        );
      }

      for (let j = 0; j < node.options.length; j++) {
        const opt = node.options[j];
        const optBlock = wrapAsBlockNode(opt.block as DialogNode);
        const optStart = generateBlock(optBlock, optCtx, {
          speaker,
          label: optBaseLabel,
          appendLines: [...appendLines],
        });
        optionFnNames.push(optStart);
      }

      const tellrawArray: TellrawComponent[] = [{ text: "" }];
      for (let j = 0; j < node.options.length; j++) {
        if (j > 0) tellrawArray.push(" ");
        const label = node.options[j].text;
        const cmd = `/function ${ctx.namespace}:dialog/${ctx.npcId}/${optionFnNames[j]}`;
        tellrawArray.push({
          text: `[${label}]`,
          color: Color.YELLOW,
          clickEvent: { action: "run_command", value: cmd },
        });
      }

      curLines.push(`tellraw @s ${JSON.stringify(tellrawArray)}`);

      finalizeCurrent();
      return curFnName;
    }

    if (node.type === "exit") {
      curLines.push("return 1");
      writeFunc(ctx.outDir, curFnName, curLines);
      return curFnName;
    }

    if (node.type === "if_statement") {
      const ifBlock = wrapAsBlockNode(node.body as DialogNode);
      const ifStart = generateBlock(
        ifBlock,
        { ...ctx, counter: -1 },
        {
          speaker,
          label: [baseLabel, `${ctx.counter}`].filter((s) => !!s).join("_"),
        }
      );
      curLines.push(
        `execute if ${node.condition} run${
          node.shouldReturn ? " return run " : " "
        }function ${ctx.namespace}:dialog/${ctx.npcId}/${ifStart}`
      );
    }
  }

  finalizeCurrent();
  return curFnName;
}
