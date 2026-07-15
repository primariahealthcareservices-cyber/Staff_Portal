import React from "react";

const rules = [
  "Maintain professionalism, honesty, and integrity in all work-related activities.",
  "Report to work on time and maintain regular attendance.",
  "Treat patients, customers, colleagues, and visitors with respect and courtesy.",
  "Maintain strict confidentiality of patient records and company information.",
  "Follow all company policies, SOPs, and applicable laws and regulations.",
  "Use company resources, systems, and internet only for official business purposes.",
  "Wear appropriate professional attire or the prescribed company uniform.",
  "Maintain a safe, clean, and healthy workplace by following all safety guidelines.",
  "Do not engage in discrimination, harassment, bullying, or inappropriate behavior.",
  "Protect company passwords, software, and confidential business information.",
  "Avoid conflicts of interest and disclose any potential conflicts to management.",
  "Do not share confidential information or represent the company on social media without authorization.",
  "Complete assigned work responsibly and meet deadlines with quality standards.",
  "Theft, fraud, violence, substance abuse, or any illegal activity is strictly prohibited.",
  "Violation of company policies may result in disciplinary action, including termination of employment."
];

const EmployeeRules = () => {
  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <h1 style={styles.heading}>Primaria Healthcare Pvt. Ltd.</h1>

        <h2 style={styles.subHeading}>Employee Rules & Regulations</h2>

        <p style={styles.description}>
          Every employee is expected to follow these rules to maintain a
          professional, ethical, and safe workplace.
        </p>

        <ol style={styles.list}>
          {rules.map((rule, index) => (
            <li key={index} style={styles.listItem}>
              {rule}
            </li>
          ))}
        </ol>

        <div style={styles.note}>
          <strong>Employee Declaration:</strong>
          <p style={{ marginTop: "10px" }}>
            I have read, understood, and agree to comply with the above
            Employee Rules & Regulations of Primaria Healthcare Pvt. Ltd. I
            understand that violation of these policies may result in
            disciplinary action, including termination of employment.
          </p>
        </div>
      </div>
    </div>
  );
};

const styles = {
  container: {
    minHeight: "100vh",
    background: "#f4f7fc",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    padding: "40px",
    fontFamily: "Arial, sans-serif",
  },

  card: {
    background: "#fff",
    width: "100%",
    maxWidth: "900px",
    borderRadius: "12px",
    padding: "35px",
    boxShadow: "0 8px 25px rgba(0,0,0,0.1)",
  },

  heading: {
    textAlign: "center",
    color: "#0d6efd",
    marginBottom: "8px",
    fontSize: "32px",
  },

  subHeading: {
    textAlign: "center",
    color: "#333",
    marginBottom: "20px",
  },

  description: {
    textAlign: "center",
    color: "#666",
    marginBottom: "25px",
    fontSize: "16px",
  },

  list: {
    paddingLeft: "25px",
    lineHeight: "1.9",
    color: "#444",
    fontSize: "16px",
  },

  listItem: {
    marginBottom: "12px",
  },

  note: {
    marginTop: "30px",
    background: "#eef6ff",
    borderLeft: "5px solid #0d6efd",
    padding: "20px",
    borderRadius: "8px",
    color: "#333",
  },
};

export default EmployeeRules;