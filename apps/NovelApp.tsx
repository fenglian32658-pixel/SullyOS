
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useOS } from '../context/OSContext';
import { NovelBook, NovelProtagonist, CharacterProfile } from '../types';
import Modal from '../components/os/Modal';
import ConfirmDialog from '../components/os/ConfirmDialog';
import { processImage } from '../utils/file';
import { NOVEL_THEMES, analyzeWriterPersonaSimple } from '../utils/novelUtils';
import NovelWriter from '../components/novel/NovelWriter';
import NovelReader from '../components/novel/NovelReader';
import NovelAuthorZone from '../components/novel/NovelAuthorZone';
import { runAuthorCatchUp } from '../utils/novelAuthor';
import { generateNovelOutline } from '../utils/novelComments';
import { generateNovelCover, fallbackCoverDataUrl, loadNovelCoverApi, saveNovelCoverApi } from '../utils/novelCover';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { Robot, MaskHappy, PenNib, Books, FolderOpen } from '@phosphor-icons/react';
import { trackEvent } from '../utils/analytics';
import TokenImg from '../components/os/TokenImg';

const NovelApp: React.FC = () => {
    const { closeApp, novels, addNovel, updateNovel, deleteNovel, characters, updateCharacter, apiConfig, addToast, userProfile, worldbooks, characterGroups } = useOS();
    
    // Navigation State
    const [view, setView] = useState<'shelf' | 'create' | 'write' | 'read' | 'settings' | 'library' | 'author'>('shelf');
    const [activeBook, setActiveBook] = useState<NovelBook | null>(null);
    const [activeTheme, setActiveTheme] = useState(NOVEL_THEMES[0]);

    // Create / Settings Form
    const [tempTitle, setTempTitle] = useState('');
    const [tempSubtitle, setTempSubtitle] = useState('');
    const [tempSummary, setTempSummary] = useState('');
    const [tempWorld, setTempWorld] = useState('');
    const [selectedCollaborators, setSelectedCollaborators] = useState<Set<string>>(new Set());
    const [collabGroupId, setCollabGroupId] = useState(GROUP_FILTER_ALL); // 共创者选择的分组筛选
    const [tempProtagonists, setTempProtagonists] = useState<NovelProtagonist[]>([]);
    
    // Cover Image State
    const [coverInputUrl, setCoverInputUrl] = useState('');
    const [tempCoverImage, setTempCoverImage] = useState('');
    const [generatingCover, setGeneratingCover] = useState(false);
    const [coverApi, setCoverApi] = useState(loadNovelCoverApi);
    const fileInputRef = useRef<HTMLInputElement>(null);
    
    // Protagonist Modal State
    const [editingProtagonist, setEditingProtagonist] = useState<NovelProtagonist | null>(null);
    const [isProtagonistModalOpen, setIsProtagonistModalOpen] = useState(false);
    
    // Protagonist Import State
    const [isProtoImportOpen, setIsProtoImportOpen] = useState(false);
    const [importTab, setImportTab] = useState<'system' | 'history'>('system');

    // Worldbook Import Modal State
    const [isWorldbookModalOpen, setIsWorldbookModalOpen] = useState(false);

    // Persona View Modal State
    const [showPersonaModal, setShowPersonaModal] = useState(false);
    const [libraryPersonaChar, setLibraryPersonaChar] = useState<CharacterProfile | null>(null);
    const [libraryGroupId, setLibraryGroupId] = useState(GROUP_FILTER_ALL); // 角色库的分组筛选
    const [isEditingPersona, setIsEditingPersona] = useState(false);
    const [personaDraft, setPersonaDraft] = useState('');

    // 弹窗展示期间角色可能被 updateCharacter 更新（如保存档案后），始终从 characters 取最新数据
    const libraryChar = useMemo(() => libraryPersonaChar ? (characters.find(c => c.id === libraryPersonaChar.id) || libraryPersonaChar) : null, [libraryPersonaChar, characters]);

    const closePersonaModal = () => { setShowPersonaModal(false); setIsEditingPersona(false); };

    const startEditPersona = () => {
        if (!libraryChar) return;
        setPersonaDraft(libraryChar.writerPersona || analyzeWriterPersonaSimple(libraryChar));
        setIsEditingPersona(true);
    };

    const savePersonaDraft = () => {
        if (!libraryChar) return;
        if (!personaDraft.trim()) { addToast('档案内容不能为空', 'error'); return; }
        updateCharacter(libraryChar.id, { writerPersona: personaDraft.trim(), writerPersonaGeneratedAt: Date.now() });
        setIsEditingPersona(false);
        addToast('创作档案已保存', 'success');
        trackEvent('保存角色创作档案');
    };

    // Dialog
    const [confirmDialog, setConfirmDialog] = useState<{ isOpen: boolean; title: string; message: string; variant: 'danger' | 'warning' | 'info'; confirmText?: string; onConfirm: () => void; } | null>(null);

    // Writer State (Lifted slightly for init)
    const [targetCharId, setTargetCharId] = useState<string | null>(null);
    const [writeDirection, setWriteDirection] = useState('');
    const [ideaText, setIdeaText] = useState('');
    const [ideaLeadId, setIdeaLeadId] = useState('');
    const [generatingOutline, setGeneratingOutline] = useState(false);
    const handleGenerateOutline = async () => {
        if (!ideaText.trim()) { addToast('先写个想法或梗概', 'error'); return; }
        setGeneratingOutline(true);
        try {
            const lead = characters.find(c => c.id === ideaLeadId) || null;
            const o = await generateNovelOutline({ apiConfig, idea: ideaText.trim(), leadChar: lead, user: userProfile });
            setTempTitle(o.title); setTempSummary(o.summary);
            setTempWorld([o.worldSetting, o.outline ? `【章节大纲】\n${o.outline}` : ''].filter(Boolean).join('\n\n'));
            setTempProtagonists(o.protagonists.map((p, i) => ({ id: `proto-${Date.now()}-${i}`, ...p })));
            if (lead) setSelectedCollaborators(new Set([lead.id]));
            addToast('大纲生成好了，检查一下再保存', 'success');
        } catch (e) { addToast(e instanceof Error ? e.message : '大纲生成失败', 'error'); }
        finally { setGeneratingOutline(false); }
    };
    useAppShortcut(ShortcutAppID.Novel, intent => {
        setShowPersonaModal(false); setIsEditingPersona(false);
        if (intent.entryId === 'library') {
            const target = characters.find(c => c.id === intent.characterId);
            setView('library'); setLibraryPersonaChar(target || null); setShowPersonaModal(!!target);
        } else if (intent.entryId === 'create') setView('create');
        else {
            const target = novels.find(book => book.id === intent.resourceId);
            setActiveBook(target || null); setTargetCharId(null); setView(target ? 'write' : 'shelf');
            if (intent.resourceId && !target) addToast('这份书稿已不存在，请重新设置槽位', 'error');
        }
    });

    // Helpers
    const getTheme = (styleId: string) => NOVEL_THEMES.find(t => t.id === styleId) || NOVEL_THEMES[0];

    const collaborators = useMemo(() => {
        if (!activeBook) return [];
        return characters.filter(c => activeBook.collaboratorIds.includes(c.id));
    }, [activeBook, characters]);

    const historyProtagonists = useMemo(() => {
        const all: NovelProtagonist[] = [];
        const seen = new Set<string>();
        novels.forEach(n => {
            n.protagonists.forEach(p => {
                const key = `${p.name}-${p.role}`;
                if (!seen.has(key)) { seen.add(key); all.push(p); }
            });
        });
        return all;
    }, [novels]);

    // 打开小说时补齐角色打卡与离线评论（静默，失败不打扰）
    const authorCatchUpRef = useRef(false);
    useEffect(() => {
        if (authorCatchUpRef.current || !characters.length) return;
        authorCatchUpRef.current = true;
        void runAuthorCatchUp({ apiConfig, characters, user: userProfile, novels });
    }, [characters, novels, apiConfig, userProfile]);

    useEffect(() => {
        if (activeBook && collaborators.length > 0 && !targetCharId) {
            setTargetCharId(collaborators[0].id);
        }
    }, [activeBook, collaborators]);

    useEffect(() => {
        if (activeBook) {
            setActiveTheme(getTheme(activeBook.coverStyle));
        }
    }, [activeBook]);

    // --- CRUD ---

    const handleCreateBook = () => {
        if (!tempTitle.trim()) { addToast('请输入标题', 'error'); return; }
        const newBook: NovelBook = {
            id: `novel-${Date.now()}`,
            title: tempTitle, subtitle: tempSubtitle, summary: tempSummary,
            coverStyle: activeTheme.id, coverImage: tempCoverImage, worldSetting: tempWorld,
            collaboratorIds: Array.from(selectedCollaborators), protagonists: tempProtagonists,
            segments: [], createdAt: Date.now(), lastActiveAt: Date.now()
        };
        addNovel(newBook);
        setActiveBook(newBook);
        setView('write');
        resetTempState();
        trackEvent('新建一本书稿');
    };

    const handleEditBookSettings = () => {
        if (!activeBook) return;
        setTempTitle(activeBook.title);
        setTempSubtitle(activeBook.subtitle || '');
        setTempSummary(activeBook.summary);
        setTempWorld(activeBook.worldSetting);
        setActiveTheme(getTheme(activeBook.coverStyle));
        setTempCoverImage(activeBook.coverImage || '');
        setSelectedCollaborators(new Set(activeBook.collaboratorIds));
        setTempProtagonists(activeBook.protagonists);
        setView('settings');
        trackEvent('打开小说设定页');
    };

    const handleSaveSettings = async () => {
        if (!activeBook) return;
        const updated = {
            ...activeBook,
            title: tempTitle, subtitle: tempSubtitle, summary: tempSummary,
            worldSetting: tempWorld, coverStyle: activeTheme.id, coverImage: tempCoverImage,
            collaboratorIds: Array.from(selectedCollaborators), protagonists: tempProtagonists,
            segments: activeBook.segments, lastActiveAt: Date.now()
        };
        await updateNovel(activeBook.id, updated);
        setActiveBook(updated);
        setView('write');
        addToast('设定已更新，内容完好', 'success');
    };

    const resetTempState = () => {
        setTempTitle(''); setTempSubtitle(''); setTempSummary(''); setTempWorld(''); setSelectedCollaborators(new Set()); setTempProtagonists([]); setTempCoverImage(''); setCoverInputUrl('');
    };

    const handleDeleteBook = async (id: string) => {
        setConfirmDialog({
            isOpen: true, title: '删除作品', message: '确定要删除这本小说吗？此操作无法撤销。', variant: 'danger',
            onConfirm: () => { deleteNovel(id); if (activeBook?.id === id) setView('shelf'); addToast('已删除', 'success'); setConfirmDialog(null); trackEvent('删除一本书稿'); }
        });
    };

    // --- Cover Image Logic ---
    const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            try {
                const base64 = await processImage(file, { maxWidth: 800, quality: 0.8 });
                setTempCoverImage(base64);
                trackEvent('上传书稿封面图');
            } catch (e) { addToast('图片处理失败', 'error'); }
        }
    };

    const handleCoverUrlBlur = () => { if (coverInputUrl) setTempCoverImage(coverInputUrl); };

    // AI 封面：配了生图模型调生图 API，没配/失败降级渐变排版封面
    const handleGenerateCover = async () => {
        if (!tempTitle.trim()) { addToast('先填书名，再生成封面', 'error'); return; }
        if (generatingCover) return;
        saveNovelCoverApi(coverApi);
        setGeneratingCover(true);
        try {
            const r = await generateNovelCover({ title: tempTitle.trim(), subtitle: tempSubtitle, summary: tempSummary, worldSetting: tempWorld }, apiConfig);
            setTempCoverImage(r.image);
            addToast(r.note || 'AI 封面生成好了', r.source === 'ai' ? 'success' : 'info');
            trackEvent('生成小说封面');
        } finally { setGeneratingCover(false); }
    };

    // 书架上直接给已有书换封面
    const handleShelfCover = async (book: NovelBook) => {
        if (generatingCover) return;
        setGeneratingCover(true);
        try {
            const r = await generateNovelCover(book, apiConfig);
            await updateNovel(book.id, { ...book, coverImage: r.image });
            addToast(r.note || `《${book.title}》封面换好了`, r.source === 'ai' ? 'success' : 'info');
        } finally { setGeneratingCover(false); }
    };

    // --- Protagonist Management ---
    const openProtagonistEdit = (p?: NovelProtagonist) => {
        setEditingProtagonist(p || { id: `proto-${Date.now()}`, name: '', role: '主角', description: '' });
        setIsProtagonistModalOpen(true);
    };

    const saveProtagonist = () => {
        if (!editingProtagonist || !editingProtagonist.name.trim()) { addToast('角色名不能为空', 'error'); return; }
        setTempProtagonists(prev => {
            const exists = prev.find(p => p.id === editingProtagonist.id);
            return exists ? prev.map(p => p.id === editingProtagonist.id ? editingProtagonist : p) : [...prev, editingProtagonist];
        });
        setIsProtagonistModalOpen(false);
        setEditingProtagonist(null);
        trackEvent('保存一个剧中人');
    };

    const handleImportProtagonist = (p: {name: string, role?: string, description: string}) => {
        const newP: NovelProtagonist = { id: `proto-${Date.now()}-${Math.random()}`, name: p.name, role: p.role || '主角', description: p.description || '' };
        setTempProtagonists(prev => [...prev, newP]);
        setIsProtoImportOpen(false);
        addToast(`已导入角色: ${p.name}`, 'success');
        trackEvent('导入一个剧中人', { source: importTab });
    };

    const importWorldbook = (wb: any) => {
        const textToAppend = `\n\n【${wb.title}】\n${wb.content}`;
        setTempWorld(prev => (prev + textToAppend).trim());
        setIsWorldbookModalOpen(false);
        addToast(`已导入设定: ${wb.title}`, 'success');
        trackEvent('导入一条世界书设定');
    };

    const ProtagonistCard = ({ p, onDelete, onClick }: { p: NovelProtagonist, onDelete?: () => void, onClick?: () => void }) => (
        <div onClick={onClick} className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm relative group cursor-pointer hover:border-slate-400 transition-colors">
            <div className="font-bold text-slate-800 text-sm flex justify-between"><span>{p.name}</span><span className="text-[10px] bg-slate-100 px-1.5 rounded text-slate-500 font-normal">{p.role}</span></div>
            <div className="text-xs text-slate-500 mt-1 line-clamp-2">{p.description || "暂无描述"}</div>
            {onDelete && <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="absolute top-1 right-1 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">×</button>}
        </div>
    );

    // --- Renderers ---

    // 4. Character Library View
    if (view === 'library') {
        return (
            <div className="h-full w-full bg-slate-50 flex flex-col font-sans animate-fade-in">
                <div className="bg-white/80 backdrop-blur-md border-b border-slate-200 shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center px-6 py-3">
                    <div className="flex justify-between items-center w-full">
                        <button onClick={() => setView('shelf')} className="p-2 -ml-2 rounded-full hover:bg-slate-100 active:scale-90 transition-transform">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                        </button>
                        <span className="font-bold text-slate-800 text-lg tracking-wide">角色库</span>
                        <div className="w-8"></div>
                    </div>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar">
                    <section>
                        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2"><Robot size={14} /> 系统角色 (AI Collaborators)</h3>
                        {/* 分组筛选（没建分组时不渲染） */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={libraryGroupId} onChange={setLibraryGroupId} className="mb-4" />
                        <div className="grid grid-cols-2 gap-4">
                            {filterCharactersByGroup(characters, characterGroups, libraryGroupId).map(c => (
                                <div key={c.id} onClick={() => { setLibraryPersonaChar(c); setShowPersonaModal(true); }} className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center gap-3 cursor-pointer hover:shadow-md transition-all active:scale-95">
                                    <TokenImg value={c.avatar} className="w-16 h-16 rounded-full object-cover border-2 border-slate-50" />
                                    <div className="text-center"><div className="font-bold text-slate-700 text-sm">{c.name}</div><div className="text-[10px] text-slate-400 mt-1 px-2 py-0.5 bg-slate-50 rounded-full">共创者</div></div>
                                </div>
                            ))}
                        </div>
                    </section>
                    <section>
                        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2"><MaskHappy size={14} /> 历史剧中人 (From History)</h3>
                        {historyProtagonists.length === 0 ? <div className="text-center py-8 text-slate-400 text-xs">暂无历史角色数据</div> : <div className="grid grid-cols-1 gap-3">{historyProtagonists.map((p, idx) => (<div key={idx} className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm"><div className="flex justify-between items-start mb-2"><span className="font-bold text-slate-800">{p.name}</span><span className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded border border-indigo-100">{p.role}</span></div><p className="text-xs text-slate-500 leading-relaxed line-clamp-3">{p.description || "暂无描述"}</p></div>))}</div>}
                    </section>
                </div>

                <Modal isOpen={showPersonaModal} title={libraryChar?.name || '角色风格'} onClose={closePersonaModal} footer={
                    isEditingPersona ? (<>
                        <button onClick={() => setIsEditingPersona(false)} className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform">取消</button>
                        <button onClick={savePersonaDraft} className="flex-1 py-3 bg-slate-800 text-white font-bold rounded-2xl active:scale-95 transition-transform">保存</button>
                    </>) : (<>
                        <button onClick={startEditPersona} className="flex-1 py-3 bg-indigo-50 text-indigo-600 font-bold rounded-2xl active:scale-95 transition-transform">编辑档案</button>
                        <button onClick={closePersonaModal} className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform">关闭</button>
                    </>)
                }>
                    <div className="max-h-[60vh] overflow-y-auto space-y-4 p-1">
                        {libraryChar ? (
                            isEditingPersona ? (
                                <div className="space-y-2">
                                    <textarea value={personaDraft} onChange={e => setPersonaDraft(e.target.value)} className="w-full h-64 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm leading-relaxed resize-none outline-none focus:border-slate-400 font-mono" />
                                    <button onClick={() => { setPersonaDraft(analyzeWriterPersonaSimple(libraryChar)); trackEvent('重置创作档案为自动分析'); }} className="text-xs text-slate-400 underline">重置为自动分析</button>
                                </div>
                            ) : (
                                <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">{libraryChar.writerPersona || analyzeWriterPersonaSimple(libraryChar)}</div>
                            )
                        ) : null}
                    </div>
                </Modal>
            </div>
        );
    }

    // 1. Shelf View
    if (view === 'shelf') {
        return (
            <div className="h-full w-full bg-slate-50 flex flex-col font-sans relative animate-fade-in">
                <ConfirmDialog isOpen={!!confirmDialog} title={confirmDialog?.title || ''} message={confirmDialog?.message || ''} variant={confirmDialog?.variant} confirmText={confirmDialog?.confirmText || (confirmDialog?.onConfirm ? '确认' : 'OK')} onConfirm={confirmDialog?.onConfirm || (() => setConfirmDialog(null))} onCancel={() => setConfirmDialog(null)} />
                <div className="bg-white/70 backdrop-blur-md z-20 shrink-0 border-b border-slate-100" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="mx-auto w-full max-w-2xl flex items-center justify-between px-4 sm:px-5 py-3">
                    <button onClick={closeApp} aria-label="返回桌面" className="p-2.5 -ml-2.5 rounded-full hover:bg-black/5 active:scale-90 transition-transform"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg></button>
                    <span className="font-black text-[22px] text-slate-800 tracking-tight">小说书架</span>
                    <div className="flex gap-2">
                        <button onClick={() => { setView('author'); trackEvent('打开作者专区'); }} className="h-10 px-3.5 bg-rose-50 text-rose-500 border border-rose-100 rounded-full flex items-center justify-center shadow-sm active:scale-95 transition-transform hover:bg-rose-100 text-xs font-bold">作者专区</button>
                        <button onClick={() => { setView('library'); trackEvent('打开角色库'); }} className="w-10 h-10 bg-white text-slate-600 border border-slate-200 rounded-full flex items-center justify-center shadow-sm active:scale-95 transition-transform hover:bg-slate-50"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" /></svg></button>
                        <button onClick={() => { setView('create'); resetTempState(); trackEvent('打开新建书稿页'); }} className="w-10 h-10 bg-slate-900 text-white rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform hover:bg-black"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg></button>
                    </div>
                    </div>
                </div>
                <div className="flex-1 overflow-y-auto no-scrollbar"><div className="mx-auto w-full max-w-2xl px-4 sm:px-5 pt-5 pb-24 grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-5">
                    {novels.map(book => {
                        const style = getTheme(book.coverStyle);
                        const wordCount = book.segments.reduce((acc, seg) => acc + (seg.type === 'story' ? seg.content.length : 0), 0);
                        const coverSrc = book.coverImage || fallbackCoverDataUrl(book);
                        const bgStyle = { backgroundImage: `url("${coverSrc}")`, backgroundSize: 'cover', backgroundPosition: 'center' };
                        return (
                            <div key={book.id} onClick={() => { setActiveBook(book); setView('read'); trackEvent('打开小说阅读器'); }} className="group relative bg-white rounded-[1.25rem] shadow-[0_10px_30px_-12px_rgba(80,70,120,0.22)] hover:shadow-[0_18px_38px_-14px_rgba(80,70,120,0.35)] hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-300 overflow-hidden border border-slate-100 cursor-pointer flex flex-col">
                                <div className={`relative w-full aspect-[3/4] shrink-0 ${style.bg}`} style={bgStyle}>
                                    {/* 书脊高光 + 底部渐隐，让封面像一本书 */}
                                    <div className="absolute inset-y-0 left-0 w-[7px] bg-gradient-to-r from-black/25 via-white/25 to-transparent pointer-events-none" aria-hidden="true" />
                                    <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/25 to-transparent pointer-events-none" aria-hidden="true" />
                                    {book.subtitle && <span className="absolute bottom-2 left-3 right-3 text-[10px] font-bold tracking-wide truncate text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">{book.subtitle}</span>}
                                </div>
                                <div className="p-3.5 flex-1 flex flex-col">
                                    <h3 className="text-[15px] font-bold leading-snug text-slate-800 line-clamp-1">{book.title}</h3>
                                    <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed mt-1 min-h-[2rem]">{book.summary || '暂无简介...'}</p>
                                    <div className="flex items-center justify-between gap-2 mt-auto pt-3 border-t border-slate-50">
                                        {characters.some(c => book.collaboratorIds.includes(c.id))
                                            ? <div className="flex -space-x-2">{characters.filter(c => book.collaboratorIds.includes(c.id)).map(c => (<TokenImg key={c.id} value={c.avatar} className="w-6 h-6 rounded-full ring-2 ring-white object-cover" />))}</div>
                                            : <span className="text-[10px] font-bold text-slate-300">独自创作</span>}
                                        <span className="text-[10px] font-bold text-slate-400 bg-slate-50 px-2 py-0.5 rounded-full tabular-nums shrink-0">{(wordCount/1000).toFixed(1)}k 字</span>
                                    </div>
                                </div>
                                <button onClick={(e) => { e.stopPropagation(); void handleShelfCover(book); }} disabled={generatingCover} className="absolute top-2 left-2.5 flex items-center gap-1 text-[10px] font-bold text-slate-600 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity bg-white/85 backdrop-blur-md rounded-full px-2.5 py-1 shadow-sm active:scale-95 disabled:opacity-60">{generatingCover && <span className="w-3 h-3 rounded-full border-2 border-slate-300 border-t-rose-500 animate-spin" />}{generatingCover ? '生成中…' : '换封面'}</button>
                                <button onClick={(e) => { e.stopPropagation(); handleDeleteBook(book.id); }} aria-label={`删除《${book.title}》`} className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center text-base leading-none text-slate-500 hover:text-red-500 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity bg-white/85 backdrop-blur-md rounded-full shadow-sm active:scale-90">×</button>
                            </div>
                        );
                    })}
                    {novels.length === 0 && (
                        <div className="col-span-full flex flex-col items-center justify-center text-center py-16 px-6 rounded-[1.75rem] border border-dashed border-slate-200 bg-white/50">
                            <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-400 flex items-center justify-center mb-4"><PenNib size={30} /></div>
                            <div className="text-sm font-bold text-slate-500 mb-1">书架还空着</div>
                            <div className="text-xs text-slate-400 leading-relaxed">点右上角的 ＋，开一本新书<br />或者给个想法，让 AI 帮你起书名和大纲</div>
                        </div>
                    )}
                </div></div>
            </div>
        );
    }

    // 2. Create / Settings View
    if (view === 'create' || view === 'settings') {
        return (
            <div className="h-full w-full bg-slate-50 flex flex-col font-sans relative animate-fade-in">
                <ConfirmDialog isOpen={!!confirmDialog} title={confirmDialog?.title || ''} message={confirmDialog?.message || ''} variant={confirmDialog?.variant} confirmText={confirmDialog?.confirmText || (confirmDialog?.onConfirm ? '确认' : 'OK')} onConfirm={confirmDialog?.onConfirm || (() => setConfirmDialog(null))} onCancel={() => setConfirmDialog(null)} />
                <div className="bg-white border-b border-slate-200 shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-16 flex items-center justify-between px-4">
                    <button onClick={() => setView(view === 'create' ? 'shelf' : 'write')} className="text-slate-500 text-sm">取消</button>
                    <span className="font-bold text-slate-800">{view === 'create' ? '新建书稿' : '小说设定'}</span>
                    <button onClick={view === 'create' ? handleCreateBook : handleSaveSettings} className="bg-slate-800 text-white px-4 py-1.5 rounded-full text-xs font-bold shadow-md active:scale-95 transition-transform">保存</button>
                    </div>
                </div>
                <div className="flex-1 overflow-y-auto p-6 space-y-8 pb-20">
                    {view === 'create' && <section className="space-y-3 bg-rose-50 border border-rose-100 rounded-3xl p-4">
                        <div className="font-black text-slate-800">给个想法，AI 帮你开书</div>
                        <textarea value={ideaText} onChange={e => setIdeaText(e.target.value)} placeholder="比如：重生回高中，追回错过的青梅竹马，甜虐…" className="w-full h-20 bg-white rounded-xl p-3 text-sm resize-none outline-none" />
                        <select value={ideaLeadId} onChange={e => setIdeaLeadId(e.target.value)} className="w-full bg-white rounded-xl px-3 py-2.5 text-sm outline-none">
                            <option value="">主角：AI 新 invent 人物</option>
                            {characters.map(c => <option key={c.id} value={c.id}>主角用我的角色：{c.name}</option>)}
                        </select>
                        <button onClick={handleGenerateOutline} disabled={generatingOutline} className="w-full py-3 rounded-2xl bg-rose-500 text-white font-bold text-sm disabled:opacity-50 active:scale-95 transition-transform">{generatingOutline ? '正在生成书名和大纲…' : '生成书名 / 简介 / 大纲'}</button>
                    </section>}
                    <section className="space-y-4">
                        <input value={tempTitle} onChange={e => setTempTitle(e.target.value)} placeholder="书名" className="w-full text-2xl font-bold bg-transparent border-b border-slate-200 py-2 outline-none focus:border-slate-800 font-serif" />
                        <input value={tempSubtitle} onChange={e => setTempSubtitle(e.target.value)} placeholder="卷名/副标题" className="w-full text-sm font-bold bg-transparent border-b border-slate-200 py-2 outline-none focus:border-slate-800 text-slate-600" />
                        <textarea value={tempSummary} onChange={e => setTempSummary(e.target.value)} placeholder="一句话简介..." className="w-full h-20 bg-slate-100 rounded-xl p-3 text-sm resize-none outline-none" />
                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">内页风格</label>
                            <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">{NOVEL_THEMES.map(t => (<button key={t.id} onClick={() => setActiveTheme(t)} className={`w-12 h-16 rounded-md shadow-sm border-2 shrink-0 ${t.bg} ${activeTheme.id === t.id ? 'border-slate-800 scale-105' : 'border-transparent'}`}></button>))}</div>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">自定义封面</label>
                            <div className="flex gap-3 items-center">
                                <div onClick={() => fileInputRef.current?.click()} className="w-16 h-24 bg-slate-100 rounded-md border-2 border-dashed border-slate-300 flex items-center justify-center cursor-pointer hover:border-slate-500 relative overflow-hidden">{tempCoverImage ? <img src={tempCoverImage} className="w-full h-full object-cover" /> : <span className="text-xs text-slate-400">+</span>}<input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleCoverUpload} /></div>
                                <div className="flex-1 space-y-2"><input value={coverInputUrl} onChange={e => setCoverInputUrl(e.target.value)} onBlur={handleCoverUrlBlur} placeholder="粘贴图片链接..." className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-slate-400" />{tempCoverImage && <button onClick={() => { setTempCoverImage(''); setCoverInputUrl(''); }} className="text-xs text-red-400 underline">清除封面</button>}</div>
                            </div>
                            <button onClick={handleGenerateCover} disabled={generatingCover} className="w-full mt-3 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-white text-sm font-bold disabled:opacity-50 active:scale-95 transition-transform">{generatingCover ? '正在生成封面…' : 'AI 生成封面 / 换一张'}</button>
                            <div className="mt-2 space-y-1.5">
                                <input value={coverApi.model} onChange={e => setCoverApi({ ...coverApi, model: e.target.value })} placeholder="生图模型名（如 gpt-image-1，留空用渐变封面）" className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-slate-400" />
                                <div className="flex gap-1.5">
                                    <input value={coverApi.baseUrl} onChange={e => setCoverApi({ ...coverApi, baseUrl: e.target.value })} placeholder="生图地址（留空跟随全局 API）" className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-slate-400" />
                                    <input value={coverApi.apiKey} onChange={e => setCoverApi({ ...coverApi, apiKey: e.target.value })} placeholder="生图 Key（留空跟随全局）" type="password" className="flex-1 min-w-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-slate-400" />
                                </div>
                                <p className="text-[10px] text-slate-400">按书名/简介/题材生成竖版封面；没配置生图模型时自动用渐变排版封面。</p>
                            </div>
                        </div>
                    </section>
                    <section className="space-y-4">
                        <div className="flex justify-between items-center"><label className="text-xs font-bold text-slate-400 uppercase block">世界观设定</label><button onClick={() => { setIsWorldbookModalOpen(true); trackEvent('打开导入世界书弹窗'); }} className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-1 rounded font-bold hover:bg-indigo-100 flex items-center gap-1"><Books size={12} /> 导入世界书</button></div>
                        <textarea value={tempWorld} onChange={e => setTempWorld(e.target.value)} placeholder="世界观设定..." className="w-full h-32 bg-white border border-slate-200 rounded-xl p-3 text-sm resize-none outline-none focus:border-slate-400" />
                    </section>
                    <section className="space-y-4">
                        <label className="text-xs font-bold text-slate-400 uppercase block">共创者</label>
                        {/* 分组筛选（没建分组时不渲染）：只影响可选项的显示，不影响已勾选共创者 */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={collabGroupId} onChange={setCollabGroupId} />
                        <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">{filterCharactersByGroup(characters, characterGroups, collabGroupId).map(c => (<div key={c.id} onClick={() => { const s = new Set(selectedCollaborators); if(s.has(c.id)) s.delete(c.id); else s.add(c.id); setSelectedCollaborators(s); }} className={`flex flex-col items-center gap-2 cursor-pointer transition-opacity ${selectedCollaborators.has(c.id) ? 'opacity-100' : 'opacity-50 grayscale'}`}><TokenImg value={c.avatar} className="w-12 h-12 rounded-full object-cover shadow-sm" /><span className="text-[10px] font-bold text-slate-600">{c.name}</span></div>))}</div>
                    </section>
                    <section className="space-y-4">
                        <div className="flex justify-between items-center"><label className="text-xs font-bold text-slate-400 uppercase">剧中人</label><div className="flex gap-2"><button onClick={() => { setIsProtoImportOpen(true); trackEvent('打开导入剧中人弹窗'); }} className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-1 rounded font-bold hover:bg-indigo-100 border border-indigo-100 flex items-center gap-1"><FolderOpen size={12} /> 导入</button><button onClick={() => openProtagonistEdit()} className="text-[10px] bg-slate-100 px-2 py-1 rounded text-slate-600 hover:bg-slate-200 transition-colors">+ 添加</button></div></div>
                        <div className="grid grid-cols-2 gap-3">{tempProtagonists.map((p, idx) => (<ProtagonistCard key={p.id} p={p} onClick={() => openProtagonistEdit(p)} onDelete={() => setTempProtagonists(tempProtagonists.filter((_, i) => i !== idx))} />))}</div>
                    </section>
                </div>
                <Modal isOpen={isProtagonistModalOpen} title="编辑角色" onClose={() => setIsProtagonistModalOpen(false)} footer={<button onClick={saveProtagonist} className="w-full py-3 bg-slate-800 text-white font-bold rounded-2xl">保存</button>}>{editingProtagonist && (<div className="space-y-4"><div><label className="text-xs font-bold text-slate-400 uppercase block mb-1">姓名</label><input value={editingProtagonist.name} onChange={e => setEditingProtagonist({...editingProtagonist, name: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold" /></div><div><label className="text-xs font-bold text-slate-400 uppercase block mb-1">定位</label><input value={editingProtagonist.role} onChange={e => setEditingProtagonist({...editingProtagonist, role: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder="主角 / 反派" /></div><div><label className="text-xs font-bold text-slate-400 uppercase block mb-1">设定</label><textarea value={editingProtagonist.description} onChange={e => setEditingProtagonist({...editingProtagonist, description: e.target.value})} className="w-full h-32 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm resize-none leading-relaxed" /></div></div>)}</Modal>
                <Modal isOpen={isProtoImportOpen} title="导入角色" onClose={() => setIsProtoImportOpen(false)}><div className="flex p-1 bg-slate-100 rounded-xl mb-3"><button onClick={() => setImportTab('system')} className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${importTab === 'system' ? 'bg-white shadow text-indigo-600' : 'text-slate-400'}`}>系统角色 (AI)</button><button onClick={() => setImportTab('history')} className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${importTab === 'history' ? 'bg-white shadow text-indigo-600' : 'text-slate-400'}`}>历史角色</button></div><div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-3 p-1">{importTab === 'system' && characters.map(c => (<button key={c.id} onClick={() => handleImportProtagonist({name: c.name, role: '客串', description: c.description})} className="w-full flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl hover:border-indigo-200 shadow-sm active:scale-95 transition-all text-left"><TokenImg value={c.avatar} className="w-8 h-8 rounded-full object-cover" /><div className="flex-1 min-w-0"><div className="font-bold text-sm text-slate-700">{c.name}</div><div className="text-[10px] text-slate-400 truncate">{c.description}</div></div></button>))}{importTab === 'history' && historyProtagonists.map((p, idx) => (<button key={`hist-${idx}`} onClick={() => handleImportProtagonist(p)} className="w-full flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl hover:border-indigo-200 shadow-sm active:scale-95 transition-all text-left"><div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-500 border border-slate-200">{p.name[0]}</div><div className="flex-1 min-w-0"><div className="font-bold text-sm text-slate-700">{p.name}</div><div className="text-[10px] text-slate-400 truncate">{p.role} - {p.description || "无描述"}</div></div></button>))}</div></Modal>
                <Modal isOpen={isWorldbookModalOpen} title="导入世界书设定" onClose={() => setIsWorldbookModalOpen(false)}><div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-2 p-1">{worldbooks.map(wb => (<button key={wb.id} onClick={() => importWorldbook(wb)} className="w-full text-left p-3 rounded-xl border border-slate-100 hover:border-indigo-300 bg-white shadow-sm active:scale-95 transition-all"><div className="font-bold text-slate-700 text-sm">{wb.title}</div><div className="text-[10px] text-slate-400 mt-1">{wb.category || '未分类'}</div></button>))}</div></Modal>
            </div>
        );
    }

    if (view === 'author') {
        return <NovelAuthorZone novels={novels} characters={characters} userProfile={userProfile} apiConfig={apiConfig} addToast={addToast} onBack={() => setView('shelf')} onOpenBook={(book) => { setActiveBook(book); setView('read'); }} />;
    }

    if (view === 'read' && activeBook) {
        const fresh = novels.find(b => b.id === activeBook.id) || activeBook;
        return <NovelReader book={fresh} characters={characters} userProfile={userProfile} apiConfig={apiConfig} addToast={addToast} onBack={() => setView('shelf')} onWrite={(d) => { setWriteDirection(d); setActiveBook(fresh); setView('write'); }} />;
    }

    // 3. Writing View (Delegated)
    if (view === 'write' && activeBook) {
        return (
            <NovelWriter 
                activeBook={activeBook}
                updateNovel={updateNovel}
                characters={characters}
                userProfile={userProfile}
                apiConfig={apiConfig}
                onBack={() => setView('shelf')}
                updateCharacter={updateCharacter}
                collaborators={collaborators}
                targetCharId={targetCharId}
                setTargetCharId={setTargetCharId}
                onOpenSettings={handleEditBookSettings}
                initialDirection={writeDirection}
            />
        );
    }

    return null;
};

export default NovelApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
