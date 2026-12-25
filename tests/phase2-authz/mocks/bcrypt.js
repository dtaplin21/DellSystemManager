'use strict';

module.exports = {
  async hash(value) {
    return `synthetic-hash:${value}`;
  },
  hashSync(value) {
    return `synthetic-hash:${value}`;
  },
  async compare() {
    return false;
  },
  compareSync() {
    return false;
  },
  async genSalt() {
    return 'synthetic-salt';
  },
  genSaltSync() {
    return 'synthetic-salt';
  },
};
