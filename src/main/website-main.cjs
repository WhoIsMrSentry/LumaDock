'use strict';
// Pairing with an account on lumadock.app. No page of the app asks for it at the moment; an account that was
// paired earlier still answers through project-mode-main.js, which reads the same file.
const os = require('node:os');
const path = require('node:path');
const { app, ipcMain, shell } = require('electron');
const i18n = require('../shared/i18n.cjs');
const { writeJson, readJson, readResponse, encryptString, decryptString } = require('./json-store.cjs');

const API_BASE = 'https://lumadock.app/wp-json/lumadock/v1/companion';
const CONNECTION_FILE = () => path.join(app.getPath('userData'), 'lumadock-connection.json');

function saveConnection(
  deviceToken,
  user
) {
  writeJson(
    CONNECTION_FILE(),
    {
      token:
        encryptString(
          deviceToken
        ),

      user:
        user ||
        null
    }
  );
}


function getConnection() {
  const saved =
    readJson(
      CONNECTION_FILE()
    );


  const token =
    saved?.token
      ?
        decryptString(
          saved.token
        )
      :
        '';


  return {
    connected:
      Boolean(
        token
      ),

    token,

    user:
      saved?.user ||
      null
  };
}


async function postJson(
  url,
  body,
  headers = {}
) {
  const response =
    await fetch(
      url,
      {
        method:
          'POST',

        headers: {
          'Content-Type':
            'application/json',

          ...headers
        },

        body:
          JSON.stringify(
            body ||
            {}
          )
      }
    );


  const data =
    await readResponse(
      response
    );


  if (
    !response.ok
  ) {
    throw new Error(
      data?.message ||
      data?.error ||
      `HTTP ${response.status}`
    );
  }


  return data;
}


// ============================================================
// LUMADOCK PAIR
// ============================================================

async function connectToLumaDock() {
  const existing =
    getConnection();


  if (
    existing.connected
  ) {
    return {
      ok: true,
      connected: true,

      user:
        existing.user
    };
  }


  const startData =
    await postJson(
      `${API_BASE}/pair/start`,
      {
        device_name:
          `LumaDock Assistent - ${os.hostname()}`
      }
    );


  if (
    !startData?.pair_code
  ) {
    throw new Error(
      'Could not start LumaDock pairing.'
    );
  }


  if (
    startData.connect_url
  ) {
    await shell.openExternal(
      startData.connect_url
    );
  }


  const startedAt =
    Date.now();


  const timeout =
    Math.max(
      60000,

      Number(
        startData.expires_in ||
        300
      ) *
      1000
    );


  while (
    Date.now() -
    startedAt <
    timeout
  ) {
    await new Promise(
      resolve =>
        setTimeout(
          resolve,
          1800
        )
    );


    const status =
      await postJson(
        `${API_BASE}/pair/status`,
        {
          pair_code:
            startData.pair_code
        }
      );


    const pairState =
      status?.state ||
      status?.status;


    if (
      pairState ===
        'approved' &&
      status?.device_token
    ) {
      saveConnection(
        status.device_token,
        status.user ||
        null
      );


      return {
        ok: true,
        connected: true,

        user:
          status.user ||
          null
      };
    }


    if (
      pairState ===
      'denied'
    ) {
      throw new Error(
        i18n.t('buddy.errors.pairingDenied')
      );
    }


    if (
      pairState ===
      'expired'
    ) {
      throw new Error(
        i18n.t('buddy.errors.pairingExpired')
      );
    }
  }


  throw new Error(
    i18n.t('buddy.errors.pairingTimeout')
  );
}


// ============================================================
// LUMADOCK STATE
// ============================================================

async function getLumaDockState() {
  const connection =
    getConnection();


  if (
    !connection.connected
  ) {
    return {
      ok: false,
      connected: false
    };
  }


  const response =
    await fetch(
      `${API_BASE}/state`,
      {
        headers: {
          'X-LumaDock-Companion-Key':
            connection.token
        }
      }
    );


  const data =
    await readResponse(
      response
    );


  if (
    !response.ok
  ) {
    return {
      ok: false,
      connected: true,

      error:
        data?.message ||
        data?.error ||
        `HTTP ${response.status}`
    };
  }


  return {
    ...(data || {}),

    ok: true,
    connected: true
  };
}


ipcMain.handle('lumadock:connect', () => connectToLumaDock());
ipcMain.handle('lumadock:get-connection', () => {
  const connection = getConnection();
  return { connected: connection.connected, user: connection.user };
});
ipcMain.handle('lumadock:get-state', () => getLumaDockState());
