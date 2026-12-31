// Prints what go-winres puts in the Windows program: icon, manifest and details. packaging/build-client.sh runs it.
const { APP_NAME, APP_FILE, APP_ID, APP_DESCRIPTION, PUBLISHER, VERSION, NUMBERS } = process.env

console.log(JSON.stringify({
  RT_GROUP_ICON: { '#3': { '0000': 'icon.ico' } }, // Wails looks for its icon under number 3
  RT_MANIFEST: {
    '#1': {
      '0409': {
        identity: { name: APP_ID, version: NUMBERS },
        description: APP_DESCRIPTION,
        'minimum-os': 'win10',
        'execution-level': 'as invoker',
        'dpi-awareness': 'per monitor v2',
        'use-common-controls-v6': true,
        'long-path-aware': true,
      },
    },
  },
  RT_VERSION: {
    '#1': {
      '0000': {
        fixed: { file_version: NUMBERS, product_version: NUMBERS },
        info: {
          '0409': {
            CompanyName: PUBLISHER,
            FileDescription: APP_NAME, // what Task Manager and the sound settings show
            FileVersion: NUMBERS,
            InternalName: APP_FILE,
            OriginalFilename: `${APP_FILE}.exe`,
            ProductName: APP_NAME,
            ProductVersion: VERSION,
          },
        },
      },
    },
  },
}, null, 2))
