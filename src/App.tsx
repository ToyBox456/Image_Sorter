import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FolderOpen, CheckSquare } from 'lucide-react';

type AppState = 'START' | 'PROCESSING' | 'DONE';

export default function App() {
  const [dirHandle, setDirHandle] = useState<any>(null);
  const [groups, setGroups] = useState<Record<string, any[]>>({});
  const [groupKeys, setGroupKeys] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [comment, setComment] = useState("");
  const [appState, setAppState] = useState<AppState>('START');
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [scale, setScale] = useState(1);
  const [isProcessing, setIsProcessing] = useState(false);
  
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const handleSelectFolder = async () => {
    try {
      // @ts-ignore
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      setDirHandle(handle);
      
      const files: any[] = [];
      // @ts-ignore
      for await (const entry of handle.values()) {
        if (entry.kind === 'file') {
          const ext = entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase();
          if (['.webp', '.jpg', '.jpeg', '.png', '.bmp'].includes(ext)) {
            files.push(entry);
          }
        }
      }
      
      files.sort((a, b) => a.name.localeCompare(b.name));
      
      const tempGroups: Record<string, any[]> = {};
      const getGroupKey = (name: string) => {
        const base = name.slice(0, name.lastIndexOf('.'));
        const key = base.replace(/[-_]?\d+[-_]?$/, '');
        return key || base;
      };
      
      for (const file of files) {
        const key = getGroupKey(file.name);
        if (!tempGroups[key]) tempGroups[key] = [];
        tempGroups[key].push(file);
      }
      
      const finalGroups: Record<string, any[]> = {};
      const finalKeys: string[] = [];
      
      Object.keys(tempGroups).sort().forEach(key => {
        const groupFiles = tempGroups[key];
        if (groupFiles.length <= 9) {
          finalGroups[key] = groupFiles;
          finalKeys.push(key);
        } else {
          for (let i = 0; i < groupFiles.length; i += 9) {
            const chunk = groupFiles.slice(i, i + 9);
            const subKey = `${key} (${Math.floor(i / 9) + 1})`;
            finalGroups[subKey] = chunk;
            finalKeys.push(subKey);
          }
        }
      });
      
      if (finalKeys.length === 0) {
        alert("No images found in the selected folder.");
        return;
      }
      
      setGroups(finalGroups);
      setGroupKeys(finalKeys);
      setCurrentIndex(0);
      setAppState('PROCESSING');
      
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error(err);
        alert("Error selecting folder: " + err.message);
      }
    }
  };

  useEffect(() => {
    if (appState !== 'PROCESSING' || !groupKeys[currentIndex]) return;
    
    let isActive = true;
    const currentKey = groupKeys[currentIndex];
    const handles = groups[currentKey];
    const newUrls: Record<string, string> = {};
    
    const loadImages = async () => {
      for (const h of handles) {
        const file = await h.getFile();
        newUrls[h.name] = URL.createObjectURL(file);
      }
      if (isActive) {
        setImageUrls(prev => {
          Object.values(prev).forEach(URL.revokeObjectURL);
          return newUrls;
        });
        setSelectedFiles(new Set());
        setComment("");
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollLeft = 0;
        }
      } else {
        Object.values(newUrls).forEach(URL.revokeObjectURL);
      }
    };
    
    loadImages();
    
    return () => {
      isActive = false;
    };
  }, [currentIndex, appState, groupKeys, groups]);

  const processFiles = async (toSave: any[], toTrash: any[]) => {
    if (!dirHandle) return;
    
    try {
      const savedDir = await dirHandle.getDirectoryHandle('Saved', { create: true });
      const trashDir = await dirHandle.getDirectoryHandle('Trash', { create: true });
      
      for (const handle of toSave) {
        const file = await handle.getFile();
        const newFileHandle = await savedDir.getFileHandle(handle.name, { create: true });
        const writable = await newFileHandle.createWritable();
        await writable.write(file);
        await writable.close();
        await dirHandle.removeEntry(handle.name);
      }
      
      for (const handle of toTrash) {
        const file = await handle.getFile();
        const newFileHandle = await trashDir.getFileHandle(handle.name, { create: true });
        const writable = await newFileHandle.createWritable();
        await writable.write(file);
        await writable.close();
        await dirHandle.removeEntry(handle.name);
      }
      
      const currentKey = groupKeys[currentIndex];
      const totalCount = groups[currentKey].length;
      const savedCount = toSave.length;
      
      let status = 'O';
      if (savedCount === 0) status = 'X';
      else if (savedCount === totalCount && totalCount >= 2) status = 'All';
      
      const BOM = "\uFEFF";
      const csvHandle = await dirHandle.getFileHandle('decision_log.csv', { create: true });
      const csvFile = await csvHandle.getFile();
      const writableCsv = await csvHandle.createWritable({ keepExistingData: true });
      
      const safeComment = comment.replace(/\n/g, " ").replace(/\r/g, "").replace(/"/g, '""');
      const row = `"${currentKey}","${status}","${safeComment}"\n`;
      
      if (csvFile.size === 0) {
        await writableCsv.write(BOM + "Group_Name,Decision,Comment\n" + row);
      } else {
        await writableCsv.write({ type: 'write', position: csvFile.size, data: row });
      }
      await writableCsv.close();
      
      if (currentIndex + 1 >= groupKeys.length) {
        setAppState('DONE');
      } else {
        setCurrentIndex(prev => prev + 1);
      }
    } catch (err: any) {
      console.error(err);
      alert("Error processing files: " + err.message);
    }
  };

  const processFilesWrapped = useCallback(async (toSave: any[], toTrash: any[]) => {
    if (isProcessing) return;
    setIsProcessing(true);
    await processFiles(toSave, toTrash);
    setIsProcessing(false);
  }, [isProcessing, dirHandle, groupKeys, currentIndex, groups, comment]);

  const handleSaveSelected = useCallback(() => {
    const currentKey = groupKeys[currentIndex];
    const handles = groups[currentKey];
    const toSave = handles.filter(h => selectedFiles.has(h.name));
    const toTrash = handles.filter(h => !selectedFiles.has(h.name));
    processFilesWrapped(toSave, toTrash);
  }, [currentIndex, groupKeys, groups, selectedFiles, processFilesWrapped]);

  const handleSaveAll = useCallback(() => {
    const currentKey = groupKeys[currentIndex];
    const handles = groups[currentKey];
    processFilesWrapped(handles, []);
  }, [currentIndex, groupKeys, groups, processFilesWrapped]);

  const handleDeleteAll = useCallback(() => {
    const currentKey = groupKeys[currentIndex];
    const handles = groups[currentKey];
    processFilesWrapped([], handles);
  }, [currentIndex, groupKeys, groups, processFilesWrapped]);

  const toggleSelection = useCallback((name: string) => {
    setSelectedFiles(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (appState !== 'PROCESSING' || isProcessing) return;
      
      if (document.activeElement?.tagName === 'INPUT') return;
      
      if (e.key === ' ') {
        e.preventDefault();
        handleSaveSelected();
      } else if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleDeleteAll();
      } else if (e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSaveAll();
      } else if (!isNaN(Number(e.key)) && Number(e.key) > 0) {
        const idx = Number(e.key) - 1;
        const currentKey = groupKeys[currentIndex];
        const handles = groups[currentKey];
        if (idx < handles.length) {
          toggleSelection(handles[idx].name);
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [appState, isProcessing, handleSaveSelected, handleDeleteAll, handleSaveAll, toggleSelection, currentIndex, groupKeys, groups]);

  const handleContainerWheel = (e: React.WheelEvent) => {
    if (e.shiftKey) return;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft += e.deltaY;
    }
  };

  return (
    <div className="flex flex-col h-screen bg-[#2b2b2b] text-white overflow-hidden font-sans">
      {appState === 'START' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-6">
          <div className="text-center max-w-2xl px-6">
            <h1 className="text-4xl font-bold mb-4">Image Sorter</h1>
            <p className="text-gray-400 text-lg mb-8">
              Select a folder containing images.<br />
              The app will group images with similar names together.<br />
              Use 1~9 keys to select images (Multiple selection supported).<br />
              Decision logs with comments will be saved automatically.
            </p>
          </div>
          <button 
            onClick={handleSelectFolder} 
            className="px-8 py-4 bg-blue-600 rounded-xl text-xl font-bold flex items-center gap-3 hover:bg-blue-700 transition-colors shadow-lg"
          >
            <FolderOpen size={28} /> Select Folder
          </button>
        </div>
      )}
      
      {appState === 'PROCESSING' && (
        <>
          <div className="p-4 text-center text-xl font-bold bg-[#2b2b2b] border-b border-[#404040]">
            Group: {groupKeys[currentIndex]} ({currentIndex + 1}/{groupKeys.length}) - {groups[groupKeys[currentIndex]].length} images
          </div>
          
          <div 
            className="flex-1 bg-[#333333] overflow-x-auto overflow-y-hidden flex items-center px-8 gap-8"
            ref={scrollContainerRef}
            onWheel={handleContainerWheel}
          >
            {groups[groupKeys[currentIndex]].map((handle: any, idx: number) => (
              <ImageCard 
                key={handle.name}
                handle={handle}
                url={imageUrls[handle.name]}
                index={idx}
                isSelected={selectedFiles.has(handle.name)}
                onToggle={() => toggleSelection(handle.name)}
                scale={scale}
                setScale={setScale}
              />
            ))}
          </div>
          
          <div className="p-6 bg-[#2b2b2b] flex flex-col gap-6 border-t border-[#404040]">
            <div className="flex items-center gap-4 max-w-4xl mx-auto w-full">
              <label className="font-bold text-lg whitespace-nowrap">메모(Comment):</label>
              <input 
                type="text" 
                value={comment}
                onChange={e => setComment(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleSaveSelected();
                }}
                placeholder="Add a comment for this group... Comment will be saved in decision_log.csv"
                className="flex-1 bg-[#505050] text-white px-4 py-3 rounded-lg outline-none focus:ring-2 focus:ring-[#00ff00] transition-shadow text-lg"
              />
            </div>
            
            <div className="flex justify-between items-center max-w-6xl mx-auto w-full">
              <button 
                onClick={handleDeleteAll} 
                disabled={isProcessing}
                className="px-8 py-4 bg-[#ff6b6b] text-white font-bold rounded-lg text-lg hover:opacity-90 disabled:opacity-50 transition-opacity shadow-md"
              >
                [Z] 모두 삭제 (Pass)
              </button>
              
              <div className="flex gap-4">
                <button 
                  onClick={handleSaveAll} 
                  disabled={isProcessing}
                  className="px-8 py-4 bg-[#748ffc] text-white font-bold rounded-lg text-lg hover:opacity-90 disabled:opacity-50 transition-opacity shadow-md"
                >
                  [A] 모두 저장 (All)
                </button>
                <button 
                  onClick={handleSaveSelected} 
                  disabled={isProcessing}
                  className="px-8 py-4 bg-[#51cf66] text-white font-bold rounded-lg text-lg hover:opacity-90 disabled:opacity-50 transition-opacity shadow-md"
                >
                  [Space] 선택 저장
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      
      {appState === 'DONE' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-6">
          <CheckSquare size={80} className="text-[#51cf66]" />
          <h2 className="text-4xl font-bold">모든 작업이 끝났습니다!</h2>
          <p className="text-xl text-gray-400">결과는 decision_log.csv에 저장되었습니다.</p>
          <button 
            onClick={() => window.location.reload()} 
            className="mt-8 px-6 py-3 bg-[#404040] hover:bg-[#505050] rounded-lg font-bold transition-colors"
          >
            처음으로 돌아가기
          </button>
        </div>
      )}
    </div>
  );
}

function ImageCard({ 
  handle, 
  url, 
  index, 
  isSelected, 
  onToggle, 
  scale, 
  setScale 
}: any) {
  const imgRef = useRef<HTMLImageElement>(null);
  
  useEffect(() => {
    const el = imgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY < 0) setScale(s => Math.min(s * 1.1, 5));
      else setScale(s => Math.max(s * 0.9, 0.1));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setScale]);

  return (
    <div 
      className={`flex flex-col p-3 rounded-xl cursor-pointer transition-all border-4 shrink-0 ${
        isSelected ? 'border-[#00ff00] bg-[#00ff00]/10' : 'border-transparent bg-[#404040] hover:bg-[#4a4a4a]'
      }`}
      onClick={onToggle}
    >
      <div className="bg-[#333333] flex-1 flex items-center justify-center overflow-hidden rounded-lg">
        {url ? (
          <img 
            ref={imgRef}
            src={url} 
            alt={handle.name} 
            style={{ 
              height: `${60 * scale}vh`,
              objectFit: 'contain'
            }} 
            className="transition-all duration-100"
          />
        ) : (
          <div className="w-64 h-64 flex items-center justify-center text-gray-500">Loading...</div>
        )}
      </div>
      <div className="mt-3 text-center font-bold text-sm truncate max-w-[300px] text-gray-200">
        [{index + 1}] {handle.name}
      </div>
    </div>
  );
}
