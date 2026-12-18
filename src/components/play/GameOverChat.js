import React, { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import styled from 'styled-components';
import { theme } from '../../styles/theme';

const Message = styled.p`
    min-height: 3em;
    max-width: 420px;
    margin: 0 auto 20px;
    font-family: 'Crimson Pro', serif;
    font-size: 1.2rem;
    line-height: 1.4;
    color: ${theme.colors.text.light};

    @media (max-height: 520px) {
        margin-bottom: 4px;
    }

    .sender {
        display: block;
        font-size: 0.85em;
        color: ${theme.colors.text.secondary};
    }
`;

// Po konci hry už chat není vidět, poslední slova soupeře proto ukážeme tady
function GameOverChat({ socket, opponentUsername }) {
    const [lastMessage, setLastMessage] = useState(null);

    useEffect(() => {
        if (!socket) return undefined;

        const handleMessage = ({ sender, message }) => {
            if (sender === opponentUsername) {
                setLastMessage(message);
            }
        };

        socket.on('chatMessage', handleMessage);
        return () => socket.off('chatMessage', handleMessage);
    }, [socket, opponentUsername]);

    return (
        <Message role="status">
            {lastMessage && (
                <>
                    <span className="sender">{opponentUsername}</span>
                    {lastMessage}
                </>
            )}
        </Message>
    );
}

GameOverChat.propTypes = {
    socket: PropTypes.object,
    opponentUsername: PropTypes.string
};

export default GameOverChat;
