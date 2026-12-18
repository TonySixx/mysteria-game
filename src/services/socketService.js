import io from 'socket.io-client';


const SERVER_URL = process.env.REACT_APP_SERVER_URL || 'http://localhost:3001';

class SocketService {
    constructor() {
        this.socket = null;
        this.gameStateCallback = null;
        this.matchFoundCallback = null;
        this.errorCallback = null;
        this.localGameState = null; // Pro optimistické aktualizace
        this.serverUrl = SERVER_URL;
        this.userId = null;
        this.userProfile = null;
        this.token = null; // Přidáme property pro JWT token
        this.autoConnect = true; // Změníme na true pro automatické připojení
        this.connectionPromise = null; // Přidáme pro sledování stavu připojení
        this.connectCallback = null;
        this.disconnectCallback = null;
    }

    isConnected() {
        return this.socket?.connected || false;
    }

    async connect() {
        // Pokud již probíhá připojování, vrátíme existující Promise
        if (this.connectionPromise) {
            return this.connectionPromise;
        }

        // Pokud je socket již připojen a má správné auth data, vrátíme true
        if (this.socket?.connected && 
            this.socket.auth?.userId === this.userId && 
            this.socket.auth?.token === this.token) {
            console.log('Socket je již připojen se správnými údaji');
            // Zavoláme callback pro připojení
            if (this.connectCallback) {
                this.connectCallback();
            }
            return true;
        }

        if (!this.token || !this.userId || !this.userProfile) {
            console.error('Chybí autentizační údaje:', {
                token: !!this.token,
                userId: !!this.userId,
                userProfile: !!this.userProfile
            });
            return false;
        }

        // Odpojíme existující socket pokud existuje
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }

        this.connectionPromise = new Promise((resolve) => {
            this.socket = io(this.serverUrl, {
                auth: {
                    token: this.token,
                    userId: this.userId,
                    username: this.userProfile.username
                },
                transports: ['websocket', 'polling'],
                reconnection: true,
                reconnectionAttempts: 5,
                reconnectionDelay: 1000
            });

            this.socket.on('connect', () => {
                console.log('Socket připojen');
                this.connectionPromise = null;
                
                // Po připojení okamžitě požádáme o seznam online hráčů
                this.socket.emit('request_online_players');
                
                if (this.connectCallback) {
                    this.connectCallback();
                }
                resolve(true);
            });

            this.socket.on('connect_error', (error) => {
                console.error('Chyba připojení socketu:', error);
                this.connectionPromise = null;
                resolve(false);
            });

            this.setupSocketListeners();
        });

        return this.connectionPromise;
    }

    setupSocketListeners() {
        if (!this.socket) return;

        this.socket.on('connect', () => {
            console.log('Socket připojen');
            if (this.connectCallback) {
                this.connectCallback();
            }
        });

        this.socket.on('disconnect', () => {
            console.log('Socket odpojen');
            if (this.disconnectCallback) {
                this.disconnectCallback();
            }
        });

        this.socket.on('connect_error', (error) => {
            console.error('Chyba připojení socketu:', error);
            if (this.errorCallback) {
                this.errorCallback('Chyba připojení k serveru');
            }
        });

        this.socket.on('gameState', (state) => {
            if (this.gameStateCallback) {
                this.gameStateCallback(state);
            }
        });

        this.socket.on('joinGameResponse', (response) => {
            if (this.matchFoundCallback) {
                this.matchFoundCallback(response);
            }
        });

        this.socket.on('error', (error) => {
            console.error('Socket error:', error);
            if (this.errorCallback) {
                this.errorCallback(error);
            }
        });

        this.socket.on('gameStarted', (gameId) => {
            console.log('Game started:', gameId);
            // Aktualizujeme lokální stav
            if (this.userProfile) {
                this.socket.emit('gameStarted', gameId); // Potvrdíme serveru, že jsme připraveni
            }
        });
    }

    joinGame() {
        if (!this.socket?.connected) {
            console.error('Socket není připojen');
            if (this.errorCallback) {
                this.errorCallback('Není připojení k serveru');
            }
            return;
        }

        if (!this.userId) {
            console.error('Uživatel není přihlášen');
            if (this.errorCallback) {
                this.errorCallback('Pro hraní se musíte přihlásit');
            }
            return;
        }

        console.log('Odesílám požadavek na připojení do hry');
        this.socket.emit('joinGame', {
            userId: this.userId,
            username: this.userProfile?.username
        });
    }

    cancelSearch() {
        if (this.socket?.connected) {
            console.log('Ruším hledání hry');
            this.socket.emit('cancelSearch');
        }
    }

    onGameState(callback) {
        this.gameStateCallback = callback;
    }

    onMatchFound(callback) {
        this.matchFoundCallback = callback;
    }

    onError(callback) {
        this.errorCallback = callback;
    }

    disconnect() {
        if (this.socket) {
            console.log('Odpojuji socket');
            this.socket.disconnect();
            this.socket = null;
            this.localGameState = null;
        }
    }

    // Herní akce
    playCard(cardData) {
        if (!this.socket?.connected) return;
        console.log('Hraji kartu:', cardData);
        this.socket.emit('playCard', cardData);
    }

    useHeroAbility() {
        if (!this.socket?.connected) return;
        console.log('Používám schopnost hrdiny');
        this.socket.emit('useHeroAbility');
    }

    attack(attackData) {
        if (!this.socket?.connected) return;
        console.log('Útočím:', attackData);
        this.socket.emit('attack', attackData);
    }

    endTurn() {
        if (!this.socket?.connected) return;
        console.log('Končím tah');
        this.socket.emit('endTurn');
    }

    setUserData(userId, userProfile) {
        this.userId = userId;
        this.userProfile = userProfile;
    }

    // Přidáme metodu pro nastavení autentizačních údajů
    setAuthData(token, userId, userProfile) {
        console.log('Nastavuji auth data:', { token: !!token, userId, profile: userProfile });
        this.token = token;
        this.userId = userId;
        this.userProfile = userProfile;
        
        if (token && userId && userProfile && this.autoConnect) {
            this.connect();
        } else if (!token || !userId || !userProfile) {
            this.disconnect();
        }
    }

    subscribeToOnlinePlayers(callback) {
        console.log('SocketService - Subscribing to online players with callback:', !!callback);
        this.onlinePlayersCallback = callback;

        const setupListener = () => {
            if (!this.socket) {
                console.error('SocketService - No socket available');
                return;
            }

            console.log('SocketService - Setting up online players listener');
            
            // Nejprve odstraníme existující listener
            this.socket.off('online_players_update');
            
            // Přidáme nový listener
            this.socket.on('online_players_update', (data) => {
                console.log('SocketService - Received online players update:', data);
                const players = data.players || data;
                
                if (this.onlinePlayersCallback) {
                    this.onlinePlayersCallback(players);
                }
            });

            // Vyžádáme si aktuální seznam hráčů
            this.socket.emit('request_online_players');
        };

        if (!this.socket?.connected) {
            console.log('Socket není připojen, připojuji...');
            this.connect().then((connected) => {
                if (connected) {
                    setupListener();
                }
            });
        } else {
            setupListener();
        }
    }

    unsubscribeFromOnlinePlayers() {
        if (this.socket) {
            this.socket.off('online_players_update');
        }
        this.onlinePlayersCallback = null;
    }

    onConnect(callback) {
        this.connectCallback = callback;
        // Pokud je socket již připojen, okamžitě zavoláme callback
        if (this.socket?.connected && callback) {
            callback();
        }
    }

    onDisconnect(callback) {
        this.disconnectCallback = callback;
    }

    // Spustí hru proti AI; difficulty je easy, medium nebo hard.
    // onFailure se zavolá, když se hru nepodaří založit.
    startAIGame(difficulty, onFailure = () => {}) {
        if (!this.socket?.connected) {
            console.error('Socket není připojen');
            if (this.errorCallback) {
                this.errorCallback('Není připojení k serveru');
            }
            onFailure();
            return;
        }

        if (!this.userId) {
            console.error('Uživatel není přihlášen');
            if (this.errorCallback) {
                this.errorCallback('Pro hraní se musíte přihlásit');
            }
            onFailure();
            return;
        }

        console.log('Odesílám požadavek na AI hru');
        
        // Přidáme handler pro chyby specifické pro AI hru
        const handleAIGameError = (error) => {
            console.error('AI Game Error:', error);
            if (this.errorCallback) {
                this.errorCallback(typeof error === 'string' ? error : error.message || 'Failed to start AI game');
            }
            onFailure();
        };

        const { socket } = this;
        socket.once('error', handleAIGameError);
        // Když hra začne, další chyby už se startem nesouvisí
        socket.once('joinGameResponse', () => socket.off('error', handleAIGameError));
        
        this.socket.emit('startAIGame', {
            userId: this.userId,
            username: this.userProfile?.username,
            difficulty
        });
    }
}

const socketService = new SocketService();
export default socketService;
