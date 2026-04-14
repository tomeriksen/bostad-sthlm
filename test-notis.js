const { execSync } = require('child_process');

execSync(`osascript -e 'display notification "Notiser fungerar!" with title "Bostad Stockholm"'`);
console.log('Notis skickad!');
