import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import styled, { keyframes } from 'styled-components';
import { FaLeaf, FaShieldAlt, FaSkull, FaTimes } from 'react-icons/fa';
import { theme } from '../../styles/theme';

// Odměny musí odpovídat serveru (game/ai/difficulties.js)
const DIFFICULTIES = [
    {
        id: 'easy',
        name: 'Easy',
        Icon: FaLeaf,
        color: '#7cb66b',
        description: 'A simple deck and a forgiving opponent. Good for learning or trying out a new deck.',
        reward: 15
    },
    {
        id: 'medium',
        name: 'Medium',
        Icon: FaShieldAlt,
        color: '#e0b04a',
        description: 'A strong deck in steady hands. Careless turns will cost you.',
        reward: 25
    },
    {
        id: 'hard',
        name: 'Hard',
        Icon: FaSkull,
        color: '#e0614a',
        description: 'A strong deck and a player who thinks ahead and expects your best answer.',
        reward: 40
    }
];

const fadeIn = keyframes`
    from { opacity: 0; }
    to { opacity: 1; }
`;

const Overlay = styled.div`
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    padding: 20px;
    overflow-y: auto;
    background: rgba(0, 0, 0, 0.8);
    animation: ${fadeIn} 0.2s ease-out;

    @media (prefers-reduced-motion: reduce) {
        animation: none;
    }
`;

const Dialog = styled.div`
    position: relative;
    width: 100%;
    max-width: 860px;
    margin: auto;
    padding: 36px 32px 32px;
    box-sizing: border-box;
    background: linear-gradient(135deg, ${theme.colors.background} 0%, ${theme.colors.secondary} 100%);
    border: 2px solid transparent;
    border-image: ${theme.colors.border.golden} 1;
    box-shadow: 0 0 40px rgba(0, 0, 0, 0.8);

    @media (max-width: 720px) {
        padding: 32px 16px 20px;
    }
`;

const CloseButton = styled.button`
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    background: none;
    border: none;
    color: ${theme.colors.text.secondary};
    cursor: pointer;

    &:hover:not(:disabled) {
        color: ${theme.colors.text.light};
    }

    &:focus-visible {
        outline: 2px solid ${theme.colors.primary};
    }

    &:disabled {
        opacity: 0.4;
        cursor: default;
    }
`;

const Title = styled.h2`
    margin: 0;
    font-family: 'Cinzel', serif;
    font-size: 1.8em;
    text-align: center;
    color: ${theme.colors.text.primary};
`;

const Subtitle = styled.p`
    margin: 8px 0 28px;
    font-family: 'Crimson Pro', serif;
    font-size: 1.1em;
    text-align: center;
    color: ${theme.colors.text.light};
    opacity: 0.85;
`;

const Options = styled.div`
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 16px;

    @media (max-width: 720px) {
        grid-template-columns: 1fr;
        gap: 12px;
    }
`;

const Option = styled.button`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 24px 18px 18px;
    background: rgba(0, 0, 0, 0.35);
    border: 2px solid ${props => props.$color}66;
    border-radius: 10px;
    color: ${theme.colors.text.light};
    font-family: 'Crimson Pro', serif;
    text-align: center;
    cursor: pointer;
    transition: transform 0.2s, border-color 0.2s, background 0.2s;

    &:hover:not(:disabled) {
        transform: translateY(-3px);
        border-color: ${props => props.$color};
        background: rgba(0, 0, 0, 0.55);
    }

    &:focus-visible {
        outline: 2px solid ${theme.colors.primary};
        outline-offset: 3px;
    }

    &:disabled {
        cursor: default;
        opacity: ${props => (props.$isChosen ? 1 : 0.4)};
        border-color: ${props => (props.$isChosen ? props.$color : `${props.$color}66`)};
    }

    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
`;

const OptionName = styled.span`
    font-family: 'Cinzel', serif;
    font-size: 1.4em;
    font-weight: bold;
    color: ${props => props.$color};
`;

const OptionDescription = styled.span`
    flex: 1;
    font-size: 1.05em;
    line-height: 1.4;
`;

const Reward = styled.span`
    margin-top: 6px;
    font-size: 1.05em;
    font-weight: bold;
    color: ${theme.colors.gold};
`;

const Status = styled.p`
    min-height: 1.5em;
    margin: 20px 0 0;
    font-family: 'Crimson Pro', serif;
    font-size: 1.1em;
    text-align: center;
    color: ${props => (props.$isError ? theme.colors.error : theme.colors.text.secondary)};
`;

function AIDifficultyModal({ startingDifficulty, error, onSelect, onClose }) {
    const dialogRef = useRef(null);
    const isStarting = Boolean(startingDifficulty);

    // Po zavření vrátíme fokus tam, kde byl
    useEffect(() => {
        const previouslyFocused = document.activeElement;
        dialogRef.current?.focus();
        return () => previouslyFocused?.focus?.();
    }, []);

    const handleKeyDown = (event) => {
        if (event.key === 'Escape' && !isStarting) {
            onClose();
            return;
        }
        if (event.key !== 'Tab') return;

        // Tabulátor nesmí odejít do menu pod oknem
        const buttons = [...dialogRef.current.querySelectorAll('button:not(:disabled)')];
        if (buttons.length === 0) {
            event.preventDefault();
            return;
        }
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    };

    const handleOverlayClick = (event) => {
        if (event.target === event.currentTarget && !isStarting) {
            onClose();
        }
    };

    return (
        <Overlay onMouseDown={handleOverlayClick}>
            <Dialog
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="ai-difficulty-title"
                tabIndex={-1}
                onKeyDown={handleKeyDown}
                style={{ outline: 'none' }}
            >
                <Title id="ai-difficulty-title">Choose your opponent</Title>
                <Subtitle>Their hero and deck are a surprise. The rules are the same for both of you.</Subtitle>
                <Options>
                    {DIFFICULTIES.map(({ id, name, Icon, color, description, reward }) => (
                        <Option
                            key={id}
                            $color={color}
                            $isChosen={startingDifficulty === id}
                            disabled={isStarting}
                            onClick={() => onSelect(id)}
                        >
                            <Icon size={34} color={color} aria-hidden="true" />
                            <OptionName $color={color}>{name}</OptionName>
                            <OptionDescription>{description}</OptionDescription>
                            <Reward>🪙 {reward} gold for a win</Reward>
                        </Option>
                    ))}
                </Options>
                <Status $isError={Boolean(error)} role="status">
                    {error || (isStarting ? 'Finding your opponent...' : '')}
                </Status>
                <CloseButton onClick={onClose} disabled={isStarting} aria-label="Close">
                    <FaTimes size={20} />
                </CloseButton>
            </Dialog>
        </Overlay>
    );
}

AIDifficultyModal.propTypes = {
    startingDifficulty: PropTypes.string,
    error: PropTypes.string,
    onSelect: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired
};

export default AIDifficultyModal;
