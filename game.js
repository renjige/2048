class Game2048 {
    constructor() {
        this.grid = [];
        this.tiles = [];
        this.gridSize = 4;
        this.score = 0;
        this.bestScore = parseInt(localStorage.getItem(`bestScore_${this.gridSize}`)) || 0;
        this.gameOver = false;
        this.gameWon = false;
        this.tileContainer = document.getElementById('tile-container');
        this.gridContainer = document.getElementById('grid-container');
        this.scoreElement = document.getElementById('score');
        this.bestScoreElement = document.getElementById('best-score');
        this.gameMessage = document.getElementById('game-message');
        this.newGameBtn = document.getElementById('new-game');
        this.gridSizeSelect = document.getElementById('grid-size');
        this.aiPlayBtn = document.getElementById('ai-play');
        this.tileIdCounter = 0;
        this.aiPlaying = false;
        this.aiInterval = null;
        
        // 音效相关
        this.audioContext = null;
        this.soundEnabled = true;
        
        // AI 优化相关
        this.initAIOptimizations();
        
        this.init();
    }

    // 初始化音频上下文
    initAudio() {
        if (this.audioContext) return;
        try {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        } catch (e) {
            console.warn('Web Audio API is not supported in this browser');
            this.soundEnabled = false;
        }
    }

    // 播放音效 (使用 Web Audio API 动态生成，无需外部音频文件)
    playSound(type) {
        if (!this.soundEnabled) return;
        this.initAudio();
        if (!this.audioContext) return;

        const oscillator = this.audioContext.createOscillator();
        const gainNode = this.audioContext.createGain();

        oscillator.connect(gainNode);
        gainNode.connect(this.audioContext.destination);

        const now = this.audioContext.currentTime;

        switch (type) {
            case 'move':
                // 简洁的移动声
                oscillator.type = 'sine';
                oscillator.frequency.setValueAtTime(400, now);
                oscillator.frequency.exponentialRampToValueAtTime(200, now + 0.05);
                gainNode.gain.setValueAtTime(0.1, now);
                gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.05);
                oscillator.start(now);
                oscillator.stop(now + 0.05);
                break;
            case 'merge':
                // 清脆的合并声
                oscillator.type = 'triangle';
                oscillator.frequency.setValueAtTime(600, now);
                oscillator.frequency.exponentialRampToValueAtTime(800, now + 0.1);
                gainNode.gain.setValueAtTime(0.2, now);
                gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
                oscillator.start(now);
                oscillator.stop(now + 0.1);
                break;
            case 'win':
                // 胜利旋律
                this.playTone(523.25, 0.1, now);     // C5
                this.playTone(659.25, 0.1, now + 0.1); // E5
                this.playTone(783.99, 0.1, now + 0.2); // G5
                this.playTone(1046.50, 0.3, now + 0.3); // C6
                break;
            case 'over':
                // 失败低音
                oscillator.type = 'sawtooth';
                oscillator.frequency.setValueAtTime(150, now);
                oscillator.frequency.linearRampToValueAtTime(50, now + 0.5);
                gainNode.gain.setValueAtTime(0.2, now);
                gainNode.gain.linearRampToValueAtTime(0.01, now + 0.5);
                oscillator.start(now);
                oscillator.stop(now + 0.5);
                break;
        }
    }

    playTone(freq, duration, startTime) {
        const osc = this.audioContext.createOscillator();
        const gain = this.audioContext.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);
        gain.gain.setValueAtTime(0.1, startTime);
        gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration);
        osc.connect(gain);
        gain.connect(this.audioContext.destination);
        osc.start(startTime);
        osc.stop(startTime + duration);
    }

    // 初始化位运算优化和预计算表
    initAIOptimizations() {
        if (this.rowMoveLeftTable) return;

        this.rowMoveLeftTable = new Uint16Array(65536);
        this.rowMoveRightTable = new Uint16Array(65536);
        this.rowScoreTable = new Float32Array(65536);
        this.transpositionTable = new Map(); // 置换表

        for (let row = 0; row < 65536; row++) {
            const line = [
                (row >> 0) & 0xf,
                (row >> 4) & 0xf,
                (row >> 8) & 0xf,
                (row >> 12) & 0xf
            ];

            // 评分逻辑 (启发式 - 针对单行)
            let score = 0.0;
            
            // 1. 空位奖金 (空位越多越好)
            let empty = 0;
            for (let i = 0; i < 4; i++) if (line[i] === 0) empty++;
            score += empty * 1000.0; // 显著提高空位权重

            // 2. 单调性
            let increasing = 0, decreasing = 0;
            for (let i = 0; i < 3; i++) {
                const v1 = line[i] === 0 ? 0 : Math.pow(2, line[i]);
                const v2 = line[i+1] === 0 ? 0 : Math.pow(2, line[i+1]);
                if (v1 > v2) decreasing += (v1 - v2);
                else if (v1 < v2) increasing += (v2 - v1);
            }
            score -= Math.min(increasing, decreasing) * 1.5;
            
            // 3. 连续性/平滑度
            for (let i = 0; i < 3; i++) {
                if (line[i] !== 0 && line[i] === line[i+1]) {
                    score += Math.pow(2, line[i]) * 2.0; 
                }
            }
            
            // 4. 基础数值权重 (蛇形排列：首尾权重极高)
            const weights = [1000, 100, 10, 1];
            for (let i = 0; i < 4; i++) {
                if (line[i] !== 0) {
                    score += Math.pow(2, line[i]) * weights[i];
                }
            }

            this.rowScoreTable[row] = score;

            // 移动逻辑
            const moveRow = (l) => {
                let nl = l.filter(x => x !== 0);
                for (let i = 0; i < nl.length - 1; i++) {
                    if (nl[i] === nl[i+1]) {
                        nl[i]++;
                        nl.splice(i + 1, 1);
                    }
                }
                while (nl.length < 4) nl.push(0);
                return nl;
            };

            const leftLine = moveRow(line);
            this.rowMoveLeftTable[row] = leftLine[0] | (leftLine[1] << 4) | (leftLine[2] << 8) | (leftLine[3] << 12);

            const rightLine = moveRow([...line].reverse()).reverse();
            this.rowMoveRightTable[row] = rightLine[0] | (rightLine[1] << 4) | (rightLine[2] << 8) | (rightLine[3] << 12);
        }
    }

    // 将网格转换为 64 位 BigInt (Bitboard)
    gridToBitboard(grid) {
        let b = 0n;
        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) {
                const val = grid[r][c];
                if (val === 0) continue;
                const power = BigInt(Math.log2(val));
                b |= (power << BigInt((r * 4 + c) * 4));
            }
        }
        return b;
    }

    // 高效位运算转置 (4x4)
    // 位运算实现的移动逻辑 (极快)
    moveBitboard(board, direction) {
        let newBoard = board;
        if (direction === 'left') {
            newBoard = BigInt(this.rowMoveLeftTable[Number(board & 0xffffn)]) |
                       (BigInt(this.rowMoveLeftTable[Number((board >> 16n) & 0xffffn)]) << 16n) |
                       (BigInt(this.rowMoveLeftTable[Number((board >> 32n) & 0xffffn)]) << 32n) |
                       (BigInt(this.rowMoveLeftTable[Number((board >> 48n) & 0xffffn)]) << 48n);
        } else if (direction === 'right') {
            newBoard = BigInt(this.rowMoveRightTable[Number(board & 0xffffn)]) |
                       (BigInt(this.rowMoveRightTable[Number((board >> 16n) & 0xffffn)]) << 16n) |
                       (BigInt(this.rowMoveRightTable[Number((board >> 32n) & 0xffffn)]) << 32n) |
                       (BigInt(this.rowMoveRightTable[Number((board >> 48n) & 0xffffn)]) << 48n);
        } else if (direction === 'up' || direction === 'down') {
            const transposed = this.transposeBitboard(board);
            let movedTransposed = this.moveBitboard(transposed, direction === 'up' ? 'left' : 'right');
            newBoard = this.transposeBitboard(movedTransposed);
        }
        return newBoard;
    }

    // 高效位运算转置 (4x4)
    transposeBitboard(b) {
        // 使用针对 4x4 4-bit 的优化位移
        let r = 0n;
        r |= (b & 0x000000000000000Fn);
        r |= (b & 0x00000000000000F0n) << 12n;
        r |= (b & 0x0000000000000F00n) << 24n;
        r |= (b & 0x000000000000F000n) << 36n;
        r |= (b & 0x00000000000F0000n) >> 12n;
        r |= (b & 0x0000000000F00000n);
        r |= (b & 0x000000000F000000n) << 12n;
        r |= (b & 0x00000000F0000000n) << 24n;
        r |= (b & 0x0000000F00000000n) >> 24n;
        r |= (b & 0x000000F000000000n) >> 12n;
        r |= (b & 0x00000F0000000000n);
        r |= (b & 0x0000F00000000000n) << 12n;
        r |= (b & 0x000F000000000000n) >> 36n;
        r |= (b & 0x00F0000000000000n) >> 24n;
        r |= (b & 0x0F00000000000000n) >> 12n;
        r |= (b & 0xF000000000000000n);
        return r;
    }

    evaluateBitboard(board) {
        // 行评分
        let score = this.rowScoreTable[Number(board & 0xffffn)] +
                   this.rowScoreTable[Number((board >> 16n) & 0xffffn)] +
                   this.rowScoreTable[Number((board >> 32n) & 0xffffn)] +
                   this.rowScoreTable[Number((board >> 48n) & 0xffffn)];
        
        // 列评分 (转置后计算行评分)
        const transposed = this.transposeBitboard(board);
        score += this.rowScoreTable[Number(transposed & 0xffffn)] +
                this.rowScoreTable[Number((transposed >> 16n) & 0xffffn)] +
                this.rowScoreTable[Number((transposed >> 32n) & 0xffffn)] +
                this.rowScoreTable[Number((transposed >> 48n) & 0xffffn)];

        // 额外全局奖励：最大值是否在角落 (非常重要)
        let maxVal = 0n;
        let maxPos = 0;
        for (let i = 0; i < 16; i++) {
            const val = (board >> BigInt(i * 4)) & 0xfn;
            if (val > maxVal) {
                maxVal = val;
                maxPos = i;
            }
        }
        
        // 四个角的位置: 0, 3, 12, 15
        if (maxPos === 0 || maxPos === 3 || maxPos === 12 || maxPos === 15) {
            score += Number(maxVal) * 5000;
        }

        return score;
    }

    init() {
        this.setupEventListeners();
        this.updateBestScore();
        this.startNewGame();
    }

    setupEventListeners() {
        document.addEventListener('keydown', (e) => this.handleKeyDown(e));
        this.newGameBtn.addEventListener('click', () => this.startNewGame());
        this.gridSizeSelect.addEventListener('change', () => this.changeGridSize());
        this.aiPlayBtn.addEventListener('click', () => this.toggleAI());
        
        let touchStartX = 0;
        let touchStartY = 0;
        
        document.addEventListener('touchstart', (e) => {
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        });
        
        document.addEventListener('touchend', (e) => {
            if (this.gameOver) return;
            
            const touchEndX = e.changedTouches[0].clientX;
            const touchEndY = e.changedTouches[0].clientY;
            
            const deltaX = touchEndX - touchStartX;
            const deltaY = touchEndY - touchStartY;
            
            const minSwipeDistance = 50;
            
            if (Math.abs(deltaX) > Math.abs(deltaY)) {
                if (Math.abs(deltaX) > minSwipeDistance) {
                    if (deltaX > 0) {
                        this.move('right');
                    } else {
                        this.move('left');
                    }
                }
            } else {
                if (Math.abs(deltaY) > minSwipeDistance) {
                    if (deltaY > 0) {
                        this.move('down');
                    } else {
                        this.move('up');
                    }
                }
            }
        });
    }

    changeGridSize() {
        this.gridSize = parseInt(this.gridSizeSelect.value);
        this.bestScore = parseInt(localStorage.getItem(`bestScore_${this.gridSize}`)) || 0;
        this.updateBestScore();
        this.startNewGame();
    }

    startNewGame() {
        this.grid = Array(this.gridSize).fill(null).map(() => Array(this.gridSize).fill(0));
        this.tiles = [];
        this.score = 0;
        this.gameOver = false;
        this.gameWon = false;
        this.tileIdCounter = 0;
        this.updateScore();
        this.hideMessage();
        this.tileContainer.innerHTML = '';
        this.createGridCells();
        
        this.addRandomTile();
        this.addRandomTile();
        this.render();
    }

    createGridCells() {
        this.gridContainer.innerHTML = '';
        this.gridContainer.style.gridTemplateColumns = `repeat(${this.gridSize}, 1fr)`;
        
        for (let i = 0; i < this.gridSize * this.gridSize; i++) {
            const cell = document.createElement('div');
            cell.className = 'grid-cell';
            this.gridContainer.appendChild(cell);
        }
    }

    addRandomTile() {
        const emptyCells = [];
        
        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                if (this.grid[row][col] === 0) {
                    emptyCells.push({ row, col });
                }
            }
        }
        
        if (emptyCells.length > 0) {
            const { row, col } = emptyCells[Math.floor(Math.random() * emptyCells.length)];
            const value = Math.random() < 0.9 ? 2 : 4;
            this.grid[row][col] = value;
            
            const tile = {
                id: this.tileIdCounter++,
                value: value,
                row: row,
                col: col,
                isNew: true,
                mergedFrom: null
            };
            
            this.tiles.push(tile);
        }
    }

    handleKeyDown(e) {
        if (this.gameOver) return;
        
        const keyMap = {
            'ArrowUp': 'up',
            'ArrowDown': 'down',
            'ArrowLeft': 'left',
            'ArrowRight': 'right',
            'w': 'up',
            's': 'down',
            'a': 'left',
            'd': 'right'
        };
        
        if (keyMap[e.key]) {
            e.preventDefault();
            this.move(keyMap[e.key]);
        }
    }

    move(direction) {
        let moved = false;
        const oldGrid = JSON.stringify(this.grid);
        
        const mergedTiles = [];
        
        switch (direction) {
            case 'up':
                moved = this.moveUp(mergedTiles);
                break;
            case 'down':
                moved = this.moveDown(mergedTiles);
                break;
            case 'left':
                moved = this.moveLeft(mergedTiles);
                break;
            case 'right':
                moved = this.moveRight(mergedTiles);
                break;
        }
        
        if (moved) {
            this.render();
            
            const hasMerge = mergedTiles.length > 0;
            if (hasMerge) {
                this.playSound('merge');
            } else {
                this.playSound('move');
            }
            
            setTimeout(() => {
                this.addRandomTile();
                this.render();
                this.updateScore();
                
                if (this.checkWin() && !this.gameWon) {
                    this.gameWon = true;
                    this.playSound('win');
                    this.showMessage('你赢了！', '继续游戏', '重新开始');
                } else if (this.checkGameOver()) {
                    this.gameOver = true;
                    this.playSound('over');
                    this.showMessage('游戏结束', '再来一局');
                }
            }, 100);
        }
    }

    moveLeft(mergedTiles) {
        let moved = false;
        
        for (let row = 0; row < this.gridSize; row++) {
            const rowTiles = this.tiles.filter(t => t.row === row).sort((a, b) => a.col - b.col);
            const newRow = this.grid[row].filter(val => val !== 0);
            
            let col = 0;
            let i = 0;
            
            while (i < rowTiles.length) {
                const tile = rowTiles[i];
                
                if (i < rowTiles.length - 1 && rowTiles[i].value === rowTiles[i + 1].value) {
                    const mergedValue = rowTiles[i].value * 2;
                    this.score += mergedValue;
                    
                    const mergedTile = {
                        id: this.tileIdCounter++,
                        value: mergedValue,
                        row: row,
                        col: col,
                        isNew: false,
                        mergedFrom: [rowTiles[i], rowTiles[i + 1]]
                    };
                    
                    mergedTiles.push(mergedTile);
                    this.grid[row][col] = mergedValue;
                    
                    rowTiles[i].col = col;
                    rowTiles[i].merged = true;
                    rowTiles[i + 1].col = col;
                    rowTiles[i + 1].merged = true;
                    
                    i += 2;
                    moved = true;
                } else {
                    if (tile.col !== col) {
                        moved = true;
                    }
                    tile.col = col;
                    this.grid[row][col] = tile.value;
                    i++;
                }
                col++;
            }
            
            for (; col < this.gridSize; col++) {
                this.grid[row][col] = 0;
            }
        }
        
        this.tiles = this.tiles.filter(t => !t.merged).concat(mergedTiles);
        
        return moved;
    }

    moveRight(mergedTiles) {
        let moved = false;
        
        for (let row = 0; row < this.gridSize; row++) {
            const rowTiles = this.tiles.filter(t => t.row === row).sort((a, b) => b.col - a.col);
            const newRow = this.grid[row].filter(val => val !== 0);
            
            let col = this.gridSize - 1;
            let i = 0;
            
            while (i < rowTiles.length) {
                const tile = rowTiles[i];
                
                if (i < rowTiles.length - 1 && rowTiles[i].value === rowTiles[i + 1].value) {
                    const mergedValue = rowTiles[i].value * 2;
                    this.score += mergedValue;
                    
                    const mergedTile = {
                        id: this.tileIdCounter++,
                        value: mergedValue,
                        row: row,
                        col: col,
                        isNew: false,
                        mergedFrom: [rowTiles[i], rowTiles[i + 1]]
                    };
                    
                    mergedTiles.push(mergedTile);
                    this.grid[row][col] = mergedValue;
                    
                    rowTiles[i].col = col;
                    rowTiles[i].merged = true;
                    rowTiles[i + 1].col = col;
                    rowTiles[i + 1].merged = true;
                    
                    i += 2;
                    moved = true;
                } else {
                    if (tile.col !== col) {
                        moved = true;
                    }
                    tile.col = col;
                    this.grid[row][col] = tile.value;
                    i++;
                }
                col--;
            }
            
            for (; col >= 0; col--) {
                this.grid[row][col] = 0;
            }
        }
        
        this.tiles = this.tiles.filter(t => !t.merged).concat(mergedTiles);
        
        return moved;
    }

    moveUp(mergedTiles) {
        let moved = false;
        
        for (let col = 0; col < this.gridSize; col++) {
            const colTiles = this.tiles.filter(t => t.col === col).sort((a, b) => a.row - b.row);
            
            let row = 0;
            let i = 0;
            
            while (i < colTiles.length) {
                const tile = colTiles[i];
                
                if (i < colTiles.length - 1 && colTiles[i].value === colTiles[i + 1].value) {
                    const mergedValue = colTiles[i].value * 2;
                    this.score += mergedValue;
                    
                    const mergedTile = {
                        id: this.tileIdCounter++,
                        value: mergedValue,
                        row: row,
                        col: col,
                        isNew: false,
                        mergedFrom: [colTiles[i], colTiles[i + 1]]
                    };
                    
                    mergedTiles.push(mergedTile);
                    this.grid[row][col] = mergedValue;
                    
                    colTiles[i].row = row;
                    colTiles[i].merged = true;
                    colTiles[i + 1].row = row;
                    colTiles[i + 1].merged = true;
                    
                    i += 2;
                    moved = true;
                } else {
                    if (tile.row !== row) {
                        moved = true;
                    }
                    tile.row = row;
                    this.grid[row][col] = tile.value;
                    i++;
                }
                row++;
            }
            
            for (; row < this.gridSize; row++) {
                this.grid[row][col] = 0;
            }
        }
        
        this.tiles = this.tiles.filter(t => !t.merged).concat(mergedTiles);
        
        return moved;
    }

    moveDown(mergedTiles) {
        let moved = false;
        
        for (let col = 0; col < this.gridSize; col++) {
            const colTiles = this.tiles.filter(t => t.col === col).sort((a, b) => b.row - a.row);
            
            let row = this.gridSize - 1;
            let i = 0;
            
            while (i < colTiles.length) {
                const tile = colTiles[i];
                
                if (i < colTiles.length - 1 && colTiles[i].value === colTiles[i + 1].value) {
                    const mergedValue = colTiles[i].value * 2;
                    this.score += mergedValue;
                    
                    const mergedTile = {
                        id: this.tileIdCounter++,
                        value: mergedValue,
                        row: row,
                        col: col,
                        isNew: false,
                        mergedFrom: [colTiles[i], colTiles[i + 1]]
                    };
                    
                    mergedTiles.push(mergedTile);
                    this.grid[row][col] = mergedValue;
                    
                    colTiles[i].row = row;
                    colTiles[i].merged = true;
                    colTiles[i + 1].row = row;
                    colTiles[i + 1].merged = true;
                    
                    i += 2;
                    moved = true;
                } else {
                    if (tile.row !== row) {
                        moved = true;
                    }
                    tile.row = row;
                    this.grid[row][col] = tile.value;
                    i++;
                }
                row--;
            }
            
            for (; row >= 0; row--) {
                this.grid[row][col] = 0;
            }
        }
        
        this.tiles = this.tiles.filter(t => !t.merged).concat(mergedTiles);
        
        return moved;
    }

    checkWin() {
        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                if (this.grid[row][col] === 2048) {
                    return true;
                }
            }
        }
        return false;
    }

    checkGameOver() {
        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                if (this.grid[row][col] === 0) {
                    return false;
                }
                
                if (col < this.gridSize - 1 && this.grid[row][col] === this.grid[row][col + 1]) {
                    return false;
                }
                
                if (row < this.gridSize - 1 && this.grid[row][col] === this.grid[row + 1][col]) {
                    return false;
                }
            }
        }
        return true;
    }

    render() {
        const containerWidth = this.tileContainer.offsetWidth;
        const gap = 15;
        const cellSize = (containerWidth - gap * (this.gridSize - 1)) / this.gridSize;
        
        const existingTiles = new Map();
        Array.from(this.tileContainer.children).forEach(el => {
            existingTiles.set(parseInt(el.dataset.tileId), el);
        });
        
        const processedIds = new Set();
        
        this.tiles.forEach(tile => {
            let tileElement = existingTiles.get(tile.id);
            
            if (!tileElement) {
                tileElement = document.createElement('div');
                tileElement.dataset.tileId = tile.id;
                this.tileContainer.appendChild(tileElement);
            }
            
            tileElement.className = `tile tile-${tile.value > 2048 ? 'super' : tile.value}`;
            if (tile.mergedFrom) {
                tileElement.classList.add('merged');
            }
            tileElement.textContent = tile.value;
            
            const left = tile.col * (cellSize + gap);
            const top = tile.row * (cellSize + gap);
            
            tileElement.style.width = `${cellSize}px`;
            tileElement.style.height = `${cellSize}px`;
            tileElement.style.left = `${left}px`;
            tileElement.style.top = `${top}px`;
            
            processedIds.add(tile.id);
        });
        
        existingTiles.forEach((element, id) => {
            if (!processedIds.has(id)) {
                element.style.opacity = '0';
                setTimeout(() => {
                    if (element.parentNode) {
                        element.parentNode.removeChild(element);
                    }
                }, 50);
            }
        });
    }

    updateScore() {
        this.scoreElement.textContent = this.score;
        
        if (this.score > this.bestScore) {
            this.bestScore = this.score;
            localStorage.setItem(`bestScore_${this.gridSize}`, this.bestScore);
            this.updateBestScore();
        }
    }

    updateBestScore() {
        this.bestScoreElement.textContent = this.bestScore;
    }

    toggleAI() {
        if (this.aiPlaying) {
            this.stopAI();
        } else {
            this.startAI();
        }
    }

    startAI() {
        this.aiPlaying = true;
        this.aiPlayBtn.textContent = '停止AI';
        this.aiPlayBtn.classList.add('active');
        
        const aiStep = () => {
            if (!this.aiPlaying || this.gameOver) {
                this.stopAI();
                return;
            }
            
            const bestMove = this.getBestMove();
            if (bestMove) {
                this.move(bestMove);
            }
            
            // 极大提高AI速度，根据状态动态调整间隔
            const interval = this.gridSize === 4 ? 50 : 100;
            this.aiInterval = setTimeout(aiStep, interval);
        };
        
        aiStep();
    }

    stopAI() {
        this.aiPlaying = false;
        this.aiPlayBtn.textContent = 'AI自动';
        this.aiPlayBtn.classList.remove('active');
        
        if (this.aiInterval) {
            clearTimeout(this.aiInterval);
            this.aiInterval = null;
        }
    }

    getBestMove() {
        if (this.gridSize !== 4) {
            return this.getBestMoveLegacy();
        }

        const board = this.gridToBitboard(this.grid);
        const directions = ['up', 'down', 'left', 'right'];
        let bestDirection = null;
        
        // 性能统计
        const startTime = performance.now();
        this.nodesSearched = 0;
        this.transpositionTable.clear();

        // 动态调整搜索深度
        let depth = 4;
        const emptyCells = this.getEmptyCells(this.grid).length;
        if (emptyCells <= 4) depth = 7;
        else if (emptyCells <= 7) depth = 6;
        else depth = 5;

        let maxScore = -Infinity;
        for (const dir of directions) {
            const nextBoard = this.moveBitboard(board, dir);
            if (nextBoard !== board) {
                const score = this.expectimaxBitboard(nextBoard, depth, false);
                if (score > maxScore) {
                    maxScore = score;
                    bestDirection = dir;
                }
            }
        }

        const endTime = performance.now();
        if (endTime - startTime > 500) {
            console.log(`AI 耗时较长: ${Math.round(endTime - startTime)}ms, 深度: ${depth}, 节点: ${this.nodesSearched}`);
        }
        
        return bestDirection;
    }

    expectimaxBitboard(board, depth, isPlayer) {
        this.nodesSearched++;
        
        // 使用 BigInt 作为置换表键，比字符串拼接快得多
        const key = (board << 8n) | BigInt(depth << 1) | BigInt(isPlayer ? 1 : 0);
        if (this.transpositionTable.has(key)) {
            return this.transpositionTable.get(key);
        }

        if (depth === 0) {
            return this.evaluateBitboard(board);
        }

        let result;
        if (isPlayer) {
            let maxScore = -Infinity;
            const directions = ['up', 'down', 'left', 'right'];
            let canMove = false;

            for (const dir of directions) {
                const nextBoard = this.moveBitboard(board, dir);
                if (nextBoard !== board) {
                    canMove = true;
                    const score = this.expectimaxBitboard(nextBoard, depth - 1, false);
                    if (score > maxScore) maxScore = score;
                }
            }
            result = canMove ? maxScore : -1e9;
        } else {
            let totalScore = 0;
            let count = 0;
            
            const emptyPositions = [];
            for (let i = 0; i < 16; i++) {
                if (((board >> BigInt(i * 4)) & 0xfn) === 0n) {
                    emptyPositions.push(i);
                }
            }

            if (emptyPositions.length === 0) {
                result = this.evaluateBitboard(board);
            } else {
                // 更加智能的 Chance Node 剪枝
                // 深度较深时只搜索前几个空位，深度较浅时搜索更多
                const maxPositions = depth > 4 ? 3 : (depth > 2 ? 6 : emptyPositions.length);
                const positionsToSearch = emptyPositions.slice(0, maxPositions);

                for (const pos of positionsToSearch) {
                    const shift = BigInt(pos * 4);
                    totalScore += 0.9 * this.expectimaxBitboard(board | (1n << shift), depth - 1, true);
                    totalScore += 0.1 * this.expectimaxBitboard(board | (2n << shift), depth - 1, true);
                    count++;
                }
                result = totalScore / count;
            }
        }

        this.transpositionTable.set(key, result);
        return result;
    }

    getBestMoveLegacy() {
        const directions = ['up', 'down', 'left', 'right'];
        let bestDirection = null;
        let bestScore = -Infinity;
        
        const moveScores = [];
        for (const direction of directions) {
            const result = this.simulateMove(direction);
            if (result.moved) {
                const score = this.expectimax(result.grid, 4, false);
                moveScores.push({ direction, score });
            }
        }
        
        moveScores.sort((a, b) => b.score - a.score);
        if (moveScores.length > 0) {
            bestDirection = moveScores[0].direction;
        }
        return bestDirection;
    }

    expectimax(grid, depth, isPlayer) {
        if (depth === 0 || this.isGameOverGrid(grid)) {
            return this.evaluateGrid(grid);
        }
        
        if (isPlayer) {
            let maxScore = -Infinity;
            const directions = ['up', 'down', 'left', 'right'];
            
            for (const direction of directions) {
                const result = this.simulateMoveOnGrid(grid, direction);
                if (result.moved) {
                    const score = this.expectimax(result.grid, depth - 1, false);
                    maxScore = Math.max(maxScore, score);
                }
            }
            
            return maxScore === -Infinity ? this.evaluateGrid(grid) : maxScore;
        } else {
            const emptyCells = this.getEmptyCells(grid);
            if (emptyCells.length === 0) {
                return this.expectimax(grid, depth - 1, true);
            }
            
            let totalScore = 0;
            const maxCellsToConsider = Math.min(emptyCells.length, 6);
            
            for (let i = 0; i < maxCellsToConsider; i++) {
                const cell = emptyCells[i];
                const grid2 = this.cloneGrid(grid);
                grid2[cell.row][cell.col] = 2;
                totalScore += 0.9 * this.expectimax(grid2, depth - 1, true);
                
                const grid4 = this.cloneGrid(grid);
                grid4[cell.row][cell.col] = 4;
                totalScore += 0.1 * this.expectimax(grid4, depth - 1, true);
            }
            
            return totalScore / maxCellsToConsider;
        }
    }

    getEmptyCells(grid) {
        const emptyCells = [];
        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                if (grid[row][col] === 0) {
                    emptyCells.push({ row, col });
                }
            }
        }
        return emptyCells;
    }

    cloneGrid(grid) {
        return grid.map(row => [...row]);
    }

    isGameOverGrid(grid) {
        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                if (grid[row][col] === 0) return false;
                if (col < this.gridSize - 1 && grid[row][col] === grid[row][col + 1]) return false;
                if (row < this.gridSize - 1 && grid[row][col] === grid[row + 1][col]) return false;
            }
        }
        return true;
    }

    simulateMoveOnGrid(grid, direction) {
        const newGrid = this.cloneGrid(grid);
        let moved = false;
        
        if (direction === 'left') {
            for (let row = 0; row < this.gridSize; row++) {
                const rowValues = newGrid[row].filter(val => val !== 0);
                const newRow = [];
                
                for (let i = 0; i < rowValues.length; i++) {
                    if (i < rowValues.length - 1 && rowValues[i] === rowValues[i + 1]) {
                        newRow.push(rowValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newRow.push(rowValues[i]);
                    }
                }
                
                while (newRow.length < this.gridSize) {
                    newRow.push(0);
                }
                
                if (JSON.stringify(newGrid[row]) !== JSON.stringify(newRow)) {
                    moved = true;
                }
                
                newGrid[row] = newRow;
            }
        } else if (direction === 'right') {
            for (let row = 0; row < this.gridSize; row++) {
                const rowValues = newGrid[row].filter(val => val !== 0).reverse();
                const newRow = [];
                
                for (let i = 0; i < rowValues.length; i++) {
                    if (i < rowValues.length - 1 && rowValues[i] === rowValues[i + 1]) {
                        newRow.push(rowValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newRow.push(rowValues[i]);
                    }
                }
                
                while (newRow.length < this.gridSize) {
                    newRow.push(0);
                }
                
                newRow.reverse();
                
                if (JSON.stringify(newGrid[row]) !== JSON.stringify(newRow)) {
                    moved = true;
                }
                
                newGrid[row] = newRow;
            }
        } else if (direction === 'up') {
            for (let col = 0; col < this.gridSize; col++) {
                const colValues = [];
                for (let row = 0; row < this.gridSize; row++) {
                    if (newGrid[row][col] !== 0) {
                        colValues.push(newGrid[row][col]);
                    }
                }
                
                const newCol = [];
                for (let i = 0; i < colValues.length; i++) {
                    if (i < colValues.length - 1 && colValues[i] === colValues[i + 1]) {
                        newCol.push(colValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newCol.push(colValues[i]);
                    }
                }
                
                while (newCol.length < this.gridSize) {
                    newCol.push(0);
                }
                
                for (let row = 0; row < this.gridSize; row++) {
                    if (newGrid[row][col] !== newCol[row]) {
                        moved = true;
                    }
                    newGrid[row][col] = newCol[row];
                }
            }
        } else if (direction === 'down') {
            for (let col = 0; col < this.gridSize; col++) {
                const colValues = [];
                for (let row = 0; row < this.gridSize; row++) {
                    if (newGrid[row][col] !== 0) {
                        colValues.push(newGrid[row][col]);
                    }
                }
                
                colValues.reverse();
                
                const newCol = [];
                for (let i = 0; i < colValues.length; i++) {
                    if (i < colValues.length - 1 && colValues[i] === colValues[i + 1]) {
                        newCol.push(colValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newCol.push(colValues[i]);
                    }
                }
                
                while (newCol.length < this.gridSize) {
                    newCol.push(0);
                }
                
                newCol.reverse();
                
                for (let row = 0; row < this.gridSize; row++) {
                    if (newGrid[row][col] !== newCol[row]) {
                        moved = true;
                    }
                    newGrid[row][col] = newCol[row];
                }
            }
        }
        
        return { grid: newGrid, moved };
    }

    simulateMove(direction) {
        const grid = JSON.parse(JSON.stringify(this.grid));
        let moved = false;
        
        if (direction === 'left') {
            for (let row = 0; row < this.gridSize; row++) {
                const rowValues = grid[row].filter(val => val !== 0);
                const newRow = [];
                
                for (let i = 0; i < rowValues.length; i++) {
                    if (i < rowValues.length - 1 && rowValues[i] === rowValues[i + 1]) {
                        newRow.push(rowValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newRow.push(rowValues[i]);
                    }
                }
                
                while (newRow.length < this.gridSize) {
                    newRow.push(0);
                }
                
                if (JSON.stringify(grid[row]) !== JSON.stringify(newRow)) {
                    moved = true;
                }
                
                grid[row] = newRow;
            }
        } else if (direction === 'right') {
            for (let row = 0; row < this.gridSize; row++) {
                const rowValues = grid[row].filter(val => val !== 0).reverse();
                const newRow = [];
                
                for (let i = 0; i < rowValues.length; i++) {
                    if (i < rowValues.length - 1 && rowValues[i] === rowValues[i + 1]) {
                        newRow.push(rowValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newRow.push(rowValues[i]);
                    }
                }
                
                while (newRow.length < this.gridSize) {
                    newRow.push(0);
                }
                
                newRow.reverse();
                
                if (JSON.stringify(grid[row]) !== JSON.stringify(newRow)) {
                    moved = true;
                }
                
                grid[row] = newRow;
            }
        } else if (direction === 'up') {
            for (let col = 0; col < this.gridSize; col++) {
                const colValues = [];
                for (let row = 0; row < this.gridSize; row++) {
                    if (grid[row][col] !== 0) {
                        colValues.push(grid[row][col]);
                    }
                }
                
                const newCol = [];
                for (let i = 0; i < colValues.length; i++) {
                    if (i < colValues.length - 1 && colValues[i] === colValues[i + 1]) {
                        newCol.push(colValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newCol.push(colValues[i]);
                    }
                }
                
                while (newCol.length < this.gridSize) {
                    newCol.push(0);
                }
                
                for (let row = 0; row < this.gridSize; row++) {
                    if (grid[row][col] !== newCol[row]) {
                        moved = true;
                    }
                    grid[row][col] = newCol[row];
                }
            }
        } else if (direction === 'down') {
            for (let col = 0; col < this.gridSize; col++) {
                const colValues = [];
                for (let row = 0; row < this.gridSize; row++) {
                    if (grid[row][col] !== 0) {
                        colValues.push(grid[row][col]);
                    }
                }
                
                colValues.reverse();
                
                const newCol = [];
                for (let i = 0; i < colValues.length; i++) {
                    if (i < colValues.length - 1 && colValues[i] === colValues[i + 1]) {
                        newCol.push(colValues[i] * 2);
                        i++;
                        moved = true;
                    } else {
                        newCol.push(colValues[i]);
                    }
                }
                
                while (newCol.length < this.gridSize) {
                    newCol.push(0);
                }
                
                newCol.reverse();
                
                for (let row = 0; row < this.gridSize; row++) {
                    if (grid[row][col] !== newCol[row]) {
                        moved = true;
                    }
                    grid[row][col] = newCol[row];
                }
            }
        }
        
        return { grid, moved };
    }

    evaluateGrid(grid) {
        let score = 0;
        
        const weights = [
            [65536, 32768, 16384, 8192, 4096, 2048, 1024, 512],
            [256, 512, 1024, 2048, 4096, 8192, 16384, 32768],
            [128, 64, 32, 16, 8, 4, 2, 1],
            [1, 2, 4, 8, 16, 32, 64, 128],
            [0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0]
        ];
        
        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                const value = grid[row][col];
                if (value !== 0) {
                    score += Math.pow(2, Math.log2(value)) * weights[row][col];
                }
            }
        }
        
        const emptyCells = grid.flat().filter(val => val === 0).length;
        score += emptyCells * 10000;
        
        const maxTile = Math.max(...grid.flat());
        if (maxTile >= 2048) {
            score += 100000;
        } else if (maxTile >= 1024) {
            score += 50000;
        } else if (maxTile >= 512) {
            score += 25000;
        } else if (maxTile >= 256) {
            score += 10000;
        } else if (maxTile >= 128) {
            score += 5000;
        }
        
        const corners = [
            grid[0][0],
            grid[0][this.gridSize - 1],
            grid[this.gridSize - 1][0],
            grid[this.gridSize - 1][this.gridSize - 1]
        ];
        const maxCorner = Math.max(...corners);
        if (maxCorner === maxTile) {
            score += 50000;
        }
        
        let smoothness = 0;
        for (let row = 0; row < this.gridSize; row++) {
            for (let col = 0; col < this.gridSize; col++) {
                const value = grid[row][col];
                if (value !== 0) {
                    if (col < this.gridSize - 1 && grid[row][col + 1] !== 0) {
                        smoothness -= Math.abs(Math.log2(value) - Math.log2(grid[row][col + 1]));
                    }
                    if (row < this.gridSize - 1 && grid[row + 1][col] !== 0) {
                        smoothness -= Math.abs(Math.log2(value) - Math.log2(grid[row + 1][col]));
                    }
                }
            }
        }
        score += smoothness * 100;
        
        let monotonicity = 0;
        for (let row = 0; row < this.gridSize; row++) {
            let increasing = 0;
            let decreasing = 0;
            for (let col = 0; col < this.gridSize - 1; col++) {
                const current = grid[row][col] !== 0 ? Math.log2(grid[row][col]) : 0;
                const next = grid[row][col + 1] !== 0 ? Math.log2(grid[row][col + 1]) : 0;
                if (current > next) {
                    decreasing += next - current;
                } else if (next > current) {
                    increasing += current - next;
                }
            }
            monotonicity += Math.max(increasing, decreasing);
        }
        
        for (let col = 0; col < this.gridSize; col++) {
            let increasing = 0;
            let decreasing = 0;
            for (let row = 0; row < this.gridSize - 1; row++) {
                const current = grid[row][col] !== 0 ? Math.log2(grid[row][col]) : 0;
                const next = grid[row + 1][col] !== 0 ? Math.log2(grid[row + 1][col]) : 0;
                if (current > next) {
                    decreasing += next - current;
                } else if (next > current) {
                    increasing += current - next;
                }
            }
            monotonicity += Math.max(increasing, decreasing);
        }
        
        score += monotonicity * 1000;
        
        return score;
    }

    showMessage(title, buttonText1, buttonText2 = null) {
        let buttonsHtml = `<button class="new-game-btn" onclick="game.continueGame()">${buttonText1}</button>`;
        
        if (buttonText2) {
            buttonsHtml += `<button class="new-game-btn" onclick="game.startNewGame()">${buttonText2}</button>`;
        } else {
            buttonsHtml = `<button class="new-game-btn" onclick="game.startNewGame()">${buttonText1}</button>`;
        }
        
        this.gameMessage.innerHTML = `
            <h2>${title}</h2>
            <p>分数: ${this.score}</p>
            <div class="message-buttons">${buttonsHtml}</div>
        `;
        this.gameMessage.classList.add('show');
    }

    continueGame() {
        this.hideMessage();
    }

    hideMessage() {
        this.gameMessage.classList.remove('show');
    }
}

const game = new Game2048();

window.addEventListener('resize', () => game.render());