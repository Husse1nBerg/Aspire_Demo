import sqlite3

def setup_database():
    conn = sqlite3.connect('hotel_agent.db')
    cursor = conn.cursor()
    # Table to log every agent action
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS agent_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        agent_name TEXT NOT NULL,
        input_data TEXT,
        output_data TEXT,
        raw_llm_response TEXT
    )
    ''')
    conn.commit()
    conn.close()
    print("Database 'hotel_agent.db' is set up.")

if __name__ == '__main__':
    setup_database()