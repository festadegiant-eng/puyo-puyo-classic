class PuyoGame {
    constructor() {
        this.COLS = 6;
        this.ROWS = 12;
        this.COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'silver', 'pink'];

        this.grid = null;
        this.pairQueue = [];
        this.activePair = null;
        this.score = 0;
        this.maxChain = 0;
        this.isProcessing = false;
        this.isGameOver = false;
        this.fallSpeed = 800;
        this.lastFallTime = 0;

        this.dom = {
            board:       document.getElementById('board'),
            score:       document.getElementById('score'),
            maxChain:    document.getElementById('max-chain'),
            nextPuyo:    document.getElementById('next-puyo'),
            nextnextPuyo:document.getElementById('nextnext-puyo'),
            chainDisplay:document.getElementById('chain-display'),
            overlayStart:document.getElementById('overlay-start'),
            overlayOver: document.getElementById('overlay-gameover'),
            finalScore:  document.getElementById('final-score'),
        };

        this._buildCells();
        window.addEventListener('keydown', this.handleInput.bind(this));
        document.getElementById('retry-btn').addEventListener('click', () => this.startGame());
        document.getElementById('start-btn').addEventListener('click', () => this.startGame());
    }

    _buildCells() {
        this.dom.board.innerHTML = '';
        for (let i = 0; i < this.ROWS * this.COLS; i++) {
            const cell = document.createElement('div');
            cell.className = 'cell';
            this.dom.board.appendChild(cell);
        }
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    _randColor() {
        return this.COLORS[Math.floor(Math.random() * this.COLORS.length)];
    }

    _genPair() {
        return { color1: this._randColor(), color2: this._randColor() };
    }

    // rotation offsets for the child puyo relative to pivot:
    //  0 = above  (dy -1)
    //  1 = right  (dx +1)
    //  2 = below  (dy +1)
    //  3 = left   (dx -1)
    _p2Offset(rot) {
        return [[0,-1],[1,0],[0,1],[-1,0]][rot];
    }

    _p2Pos(x, y, rot) {
        const [dx, dy] = this._p2Offset(rot);
        return { x: x + dx, y: y + dy };
    }

    _isValidPos(x, y) {
        return x >= 0 && x < this.COLS && y >= 0 && y < this.ROWS && !this.grid[y][x];
    }

    _canMove(nx, ny, nRot) {
        const p2 = this._p2Pos(nx, ny, nRot);
        return this._isValidPos(nx, ny) && this._isValidPos(p2.x, p2.y);
    }

    // ─── Game Lifecycle ────────────────────────────────────────────────────────

    startGame() {
        this.grid = Array.from({ length: this.ROWS }, () => Array(this.COLS).fill(null));
        this.score = 0;
        this.maxChain = 0;
        this.isProcessing = false;
        this.isGameOver = false;
        this.fallSpeed = 800;
        this.pairQueue = [this._genPair(), this._genPair(), this._genPair()];

        this.dom.score.textContent = '000000';
        this.dom.maxChain.textContent = '0';
        this.dom.overlayStart.classList.remove('visible');
        this.dom.overlayOver.classList.remove('visible');

        this.spawnPair();
        this.lastFallTime = performance.now();
        requestAnimationFrame(this.gameLoop.bind(this));
    }

    spawnPair() {
        const pair = this.pairQueue.shift();
        this.pairQueue.push(this._genPair());

        // Pivot at col 2, row 1. Child at rot=0 is row 0 (above).
        this.activePair = { x: 2, y: 1, rotation: 0, color1: pair.color1, color2: pair.color2 };

        if (!this._canMove(this.activePair.x, this.activePair.y, this.activePair.rotation)) {
            this.endGame();
            return;
        }
        this.updatePreview();
    }

    endGame() {
        this.isGameOver = true;
        this.dom.finalScore.textContent = this.score.toLocaleString();
        this.dom.overlayOver.classList.add('visible');
    }

    // ─── Game Loop ─────────────────────────────────────────────────────────────

    gameLoop(ts) {
        if (this.isGameOver || this.isProcessing) return;

        if (ts - this.lastFallTime > this.fallSpeed) {
            this.moveDown();
            this.lastFallTime = ts;
        }

        this.render();
        requestAnimationFrame(this.gameLoop.bind(this));
    }

    // ─── Movement ──────────────────────────────────────────────────────────────

    moveDown() {
        if (this._canMove(this.activePair.x, this.activePair.y + 1, this.activePair.rotation)) {
            this.activePair.y++;
        } else {
            this.lockPair();
        }
    }

    hardDrop() {
        while (this._canMove(this.activePair.x, this.activePair.y + 1, this.activePair.rotation)) {
            this.activePair.y++;
        }
        this.lockPair();
    }

    rotate(dir) {
        const { x, y, rotation } = this.activePair;
        const nextRot = (rotation + dir + 4) % 4;

        if (this._canMove(x, y, nextRot)) {
            this.activePair.rotation = nextRot;
            return;
        }
        // Wall kick: try ±1, ±2 columns
        for (const kick of [-1, 1, -2, 2]) {
            if (this._canMove(x + kick, y, nextRot)) {
                this.activePair.x += kick;
                this.activePair.rotation = nextRot;
                return;
            }
        }
    }

    // ─── Lock & Chain ──────────────────────────────────────────────────────────

    async lockPair() {
        this.isProcessing = true;

        const { x, y, rotation, color1, color2 } = this.activePair;
        const p2 = this._p2Pos(x, y, rotation);
        this.grid[y][x]     = color1;
        this.grid[p2.y][p2.x] = color2;
        this.activePair = null;

        await this.applyGravity();

        let chain = 0;
        while (true) {
            const matches = this.findMatches();
            if (!matches.length) break;

            chain++;
            if (chain > this.maxChain) {
                this.maxChain = chain;
                this.dom.maxChain.textContent = chain;
            }

            this.showChain(chain);
            await this.highlightAndRemove(matches, chain);
            await this.applyGravity();
        }

        this.isProcessing = false;
        if (!this.isGameOver) {
            this.spawnPair();
            this.lastFallTime = performance.now();
            requestAnimationFrame(this.gameLoop.bind(this));
        }
    }

    // ─── Core Logic ───────────────────────────────────────────────────────────

    findMatches() {
        const visited = Array.from({ length: this.ROWS }, () => Array(this.COLS).fill(false));
        const result = [];

        for (let r = 0; r < this.ROWS; r++) {
            for (let c = 0; c < this.COLS; c++) {
                if (!this.grid[r][c] || visited[r][c]) continue;

                const color = this.grid[r][c];
                const cluster = [];
                const stack = [[r, c]];
                visited[r][c] = true;

                while (stack.length) {
                    const [cr, cc] = stack.pop();
                    cluster.push([cr, cc]);
                    for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
                        const nr = cr + dr, nc = cc + dc;
                        if (nr >= 0 && nr < this.ROWS && nc >= 0 && nc < this.COLS
                            && !visited[nr][nc] && this.grid[nr][nc] === color) {
                            visited[nr][nc] = true;
                            stack.push([nr, nc]);
                        }
                    }
                }

                if (cluster.length >= 4) result.push(...cluster);
            }
        }
        return result;
    }

    async highlightAndRemove(matches, chain) {
        this.render(matches);
        await new Promise(r => setTimeout(r, 500));
        matches.forEach(([r, c]) => { this.grid[r][c] = null; });
        this.score += matches.length * 10 * chain;
        this.dom.score.textContent = this.score.toString().padStart(6, '0');
        this.render();
    }

    async applyGravity() {
        // Compact each column downward
        for (let c = 0; c < this.COLS; c++) {
            let writeRow = this.ROWS - 1;
            for (let r = this.ROWS - 1; r >= 0; r--) {
                if (this.grid[r][c]) {
                    this.grid[writeRow][c] = this.grid[r][c];
                    if (writeRow !== r) this.grid[r][c] = null;
                    writeRow--;
                }
            }
        }
        this.render();
        await new Promise(r => setTimeout(r, 120));
    }

    // ─── Rendering ────────────────────────────────────────────────────────────

    render(matchingCells = []) {
        const cells = this.dom.board.children;
        const matchSet = new Set(matchingCells.map(([r, c]) => `${r},${c}`));

        // Ghost Y: lowest valid pivot row
        let ghostY = null;
        if (this.activePair) {
            ghostY = this.activePair.y;
            while (this._canMove(this.activePair.x, ghostY + 1, this.activePair.rotation)) {
                ghostY++;
            }
        }

        for (let i = 0; i < cells.length; i++) {
            const r = Math.floor(i / this.COLS);
            const c = i % this.COLS;
            const cell = cells[i];
            cell.innerHTML = '';

            // Fixed grid puyos
            if (this.grid[r][c]) {
                const el = document.createElement('div');
                el.className = `puyo ${this.grid[r][c]}${matchSet.has(`${r},${c}`) ? ' removing' : ''}`;
                cell.appendChild(el);
            }

            if (!this.activePair) continue;

            const { x, y, rotation, color1, color2 } = this.activePair;
            const p2 = this._p2Pos(x, y, rotation);
            const gp2 = this._p2Pos(x, ghostY, rotation);

            // Ghost (only when it differs from current position)
            if (ghostY !== y) {
                const isGhostPivot = r === ghostY && c === x;
                const isGhostChild = r === gp2.y && c === gp2.x;
                if (isGhostPivot || isGhostChild) {
                    const el = document.createElement('div');
                    el.className = `puyo ${isGhostPivot ? color1 : color2} ghost`;
                    cell.appendChild(el);
                }
            }

            // Active pair
            const isPivot = r === y && c === x;
            const isChild = r === p2.y && c === p2.x;
            if (isPivot || isChild) {
                const el = document.createElement('div');
                el.className = `puyo ${isPivot ? color1 : color2} active`;
                cell.appendChild(el);
            }
        }
    }

    updatePreview() {
        const renderPair = (container, pair) => {
            container.innerHTML = '';
            // child (color2) spawns above pivot, so show it on top
            const top = document.createElement('div');
            top.className = `puyo ${pair.color2}`;
            const bottom = document.createElement('div');
            bottom.className = `puyo ${pair.color1}`;
            container.appendChild(top);
            container.appendChild(bottom);
        };
        renderPair(this.dom.nextPuyo,     this.pairQueue[0]);
        renderPair(this.dom.nextnextPuyo, this.pairQueue[1]);
    }

    showChain(count) {
        const labels = ['', 'CHAIN!', 'DOUBLE!', 'TRIPLE!', 'QUAD!', 'FEVER!', 'BLAZE!'];
        const text = count < labels.length ? `${count} ${labels[count]}` : `${count} CHAIN!!!`;
        const el = this.dom.chainDisplay;
        el.textContent = text;
        el.classList.remove('show');
        void el.offsetWidth;
        el.classList.add('show');
    }

    // ─── Input ────────────────────────────────────────────────────────────────

    handleInput(e) {
        if (this.isGameOver || this.isProcessing || !this.activePair) return;

        switch (e.key) {
            case 'ArrowLeft':
                if (this._canMove(this.activePair.x - 1, this.activePair.y, this.activePair.rotation))
                    this.activePair.x--;
                break;
            case 'ArrowRight':
                if (this._canMove(this.activePair.x + 1, this.activePair.y, this.activePair.rotation))
                    this.activePair.x++;
                break;
            case 'ArrowDown':
                this.moveDown();
                this.lastFallTime = performance.now();
                break;
            case 'ArrowUp':
                e.preventDefault();
                this.hardDrop();
                return;
            case 'x': case 'X': case ' ':
                e.preventDefault();
                this.rotate(1);
                break;
            case 'z': case 'Z':
                this.rotate(-1);
                break;
            default:
                return;
        }
        this.render();
    }
}

document.addEventListener('DOMContentLoaded', () => { new PuyoGame(); });
