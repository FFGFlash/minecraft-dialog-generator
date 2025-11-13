import { END, Token, Tokenizer } from "./tokenizer";

export class Parser<
  P extends ParserTable,
  N extends
    | ReturnType<Extract<P[keyof P], (...args: any) => any>>
    | Extract<P[keyof P], Node>
> {
  #tokenizer;
  #parsers;

  constructor(tokenizer: Tokenizer, parsers: P) {
    this.#tokenizer = tokenizer;
    this.#parsers = parsers;
  }

  parse(src: string): N[] {
    const tokens = [...this.#tokenizer.tokenize(src)];
    let i = 0;

    const peek = () => tokens[i];
    const consume = () => tokens[i++];
    const expect = (type: string, msg?: string) => {
      const t = peek();
      if (!t || t.type !== type)
        throw new Error(msg || `Expected ${type} got ${String(t?.type)}`);
      return consume();
    };
    const parse = (token: Token) => {
      if (typeof token.type === "symbol")
        throw new Error("Unexpected symbol token");
      let p = this.#parsers[token.type];
      if (!p) throw new Error(`Unexpected token ${token.type} ${token.value}`);
      if (typeof p === "function") p = p({ peek, consume, expect, parse });
      return p as N;
    };

    const body: N[] = [];

    while (i < tokens.length) {
      const token = consume();
      if (token.type === END) break;
      body.push(parse(token));
    }

    return body;
  }
}

export type Node = { type: string } & Record<string, any>;

export type ParserTable<N extends Node = Node> = Record<
  string,
  ParserCallback<N>
>;

export type ParserCallback<N extends Node> =
  | N
  | ((ctx: Context<N>) => Readonly<N>);

export type Context<N extends Node> = {
  peek: () => Token;
  consume: () => Token;
  expect: (type: string, msg?: string) => Token;
  parse: (token: Token) => N;
};

export type ParserNode<T extends Parser<any, any>> = T extends Parser<
  any,
  infer N
>
  ? N
  : never;
