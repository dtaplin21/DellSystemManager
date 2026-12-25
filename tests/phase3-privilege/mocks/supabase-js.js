'use strict';

const { createRecordingClient } = require('../helpers/supabase-recorder');

module.exports = {
  createClient: createRecordingClient,
};
