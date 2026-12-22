const RISK = /\b(?:errors?|err|fail(?:ed|ures?|ing|s)?|warn(?:ings?)?|denied|fatal|panic|exception|traceback|assertion|abort(?:ed)?|conflict|timeout|timed out|not found|cannot|unsafe|risk|deprecated|vulnerabilit(?:y|ies)|segmentation fault|EACCES|ENOENT|EPERM|ENOMEM|ECONNREFUSED|[\w$]+(?:Error|Exception)|exit(?:ed)?(?: with)?(?: status| code)?[: =]+[1-9]\d*)\b|npm ERR!|ошибк|предупреждени|отказано/i;

export function riskOffset(line: string): number {
  return line.search(RISK);
}

export function isRisk(line: string): boolean {
  return riskOffset(line) >= 0;
}
