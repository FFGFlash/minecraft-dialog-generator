export const END = Symbol("END");

export class Tokenizer {
  #tokenTypes;

  constructor(tokenTypes: TokenType[]) {
    this.#tokenTypes = tokenTypes;
  }

  *tokenize(src: string): Generator<Token, void, unknown> {
    let index = 0;
    while (index < src.length) {
      let hasMatch = false;

      for (const { matcher, type, value } of this.#tokenTypes) {
        const currentMatcher = new RegExp(matcher.source, "y");
        currentMatcher.lastIndex = index;
        const matched = currentMatcher.exec(src);
        if (matched == null) continue;
        index += matched[0].length;
        hasMatch = true;
        if (type == null) continue;
        const token: Token = { type, index };
        if (value) token.value = value(matched);
        yield token;
      }

      if (!hasMatch) throw new Error(`Unexpected token at index ${index}`);
    }

    yield { type: END };
  }
}

export interface Token {
  type: string | symbol;
  index?: number;
  value?: any;
}

export interface TokenType {
  matcher: RegExp;
  type?: string | null;
  value?: (match: RegExpMatchArray) => any;
}
