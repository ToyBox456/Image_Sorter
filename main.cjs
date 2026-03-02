const { app, BrowserWindow, session } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      nodeIntegration: false, // 보안을 위해 false 권장
      contextIsolation: true,
      sandbox: false // File System Access API 원활한 작동을 위해
    },
  });

  // 빌드된 폴더(dist)의 index.html을 로드합니다.
  win.loadFile(path.join(__dirname, 'dist/index.html'));
  
  // 메뉴바 숨기기 (깔끔한 앱처럼 보이게 함)
  // win.setMenu(null); 
}

app.whenReady().then(() => {
  // 폴더 접근 권한을 명시적으로 처리 (Electron 보안 정책 대응)
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(true);
  });
  
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});