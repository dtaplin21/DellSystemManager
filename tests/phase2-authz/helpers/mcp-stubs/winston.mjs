function fakeLogger() {
  return {
    info() {},
    error() {},
    warn() {},
    debug() {},
    add() {},
  };
}

const format = {
  combine() {
    return {};
  },
  timestamp() {
    return {};
  },
  errors() {
    return {};
  },
  json() {
    return {};
  },
  colorize() {
    return {};
  },
  simple() {
    return {};
  },
};

const transports = {
  File: class File {},
  Console: class Console {},
};

export function createLogger() {
  return fakeLogger();
}

export { format, transports };

export default {
  createLogger,
  format,
  transports,
};
