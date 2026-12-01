const bcrypt = require("bcryptjs");
const session = require("express-session");
const express = require("express");

var app = express();
app.use(express.urlencoded({ extended: true }));
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax"
    }
}));

app.use((req, res, next) => {
    res.locals.user = req.session.user || null;
    next();
});
app.set('view engine', 'pug');
app.set('views', __dirname + '/views');

// Database connection
const db = require('./services/db');

// Add static files location
app.use(express.static("static"));

// Restrict account-specific pages and actions.
function requireRole(role) {
    return (req, res, next) => {
        if (!req.session.user) return res.redirect("/login");
        if (req.session.user.role !== role) return res.status(403).send("Access denied");
        next();
    };
}
app.use("/student", requireRole("student"));
app.use("/applications", requireRole("student"));
app.use("/employer", requireRole("employer"));

// Home page route
app.get("/", function(req, res) {
    res.redirect(req.session.user ? `/${req.session.user.role}/dashboard` : "/login");
});

// Hello route
app.get("/hello/:name", function(req, res) {
    console.log(req.params);
    res.send("Hello " + req.params.name);
});

// Test database connection - TalentBridge opportunities
app.get("/db_test", async function(req, res) {
    try {
        const sql = "SELECT * FROM opportunities";
        const results = await db.query(sql);

        console.log(results);

        res.render('opportunities', {
            opportunities: results
        });

    } catch (error) {
        console.error("Database error:", error);
        res.status(500).send("Unable to retrieve TalentBridge opportunities.");
    }
});

// Opportunities Search Page
app.get("/opportunities", async function(req, res) {
    try {
        const results = await db.query(`
            SELECT
                o.opportunity_id,
                o.title,
                o.description,
                o.location,
                o.deadline,
                o.status,
                e.company_name
            FROM opportunities o
            JOIN employer_profiles e
                ON o.employer_id = e.employer_id
            WHERE o.status = 'open'
            ORDER BY o.deadline ASC
        `);

        res.render("opportunities", {
            title: "Explore Opportunities",
            opportunities: results
        });

    } catch (error) {
        console.error("Opportunities page error:", error);
        res.status(500).send("Unable to load opportunities");
    }
});


// Student Dashboard
app.get("/student/dashboard", async function(req, res) {
    try {
        // Get student profile
        const profile = await db.query(`
            SELECT
                u.name,
                u.email,
                sp.education,
                sp.experience,
                sp.location
            FROM users u
            JOIN student_profiles sp
                ON u.user_id = sp.user_id
            WHERE sp.student_id = ?
        `, [req.session.user.profile_id]);

        if (profile.length === 0) {
            return res.status(404).send("Student not found");
        }

        // Get student skills
        const skills = await db.query(`
            SELECT s.skill_name, ss.proficiency
            FROM student_skills ss
            JOIN skills s
                ON ss.skill_id = s.skill_id
            WHERE ss.student_id = ?
        `, [req.session.user.profile_id]);

        // Get recent applications
        const applications = await db.query(`
            SELECT
                o.title,
                a.application_status,
                a.application_date
            FROM applications a
            JOIN opportunities o
                ON a.opportunity_id = o.opportunity_id
            WHERE a.student_id = ?
            ORDER BY a.application_date DESC
        `, [req.session.user.profile_id]);

        // Get skill match recommendations
        const recommendations = await db.query(`
            SELECT
                o.title,
                o.location,
                sm.match_percentage
            FROM skill_matches sm
            JOIN opportunities o
                ON sm.opportunity_id = o.opportunity_id
            WHERE sm.student_id = ?
            ORDER BY sm.match_percentage DESC
        `, [req.session.user.profile_id]);

        res.render("student-dashboard", {
            title: "Student Dashboard",
            student: profile[0],
            skills: skills,
            applications: applications,
            recommendations: recommendations
        });

    } catch (error) {
        console.error("Student dashboard error:", error);
        res.status(500).send("Unable to load student dashboard");
    }
});
// Student Profile Page

async function showStudentProfile(req, res, view) {
    try {
        const rows = await db.query(`
            SELECT sp.*, u.name, u.email
            FROM student_profiles sp JOIN users u ON sp.user_id = u.user_id
            WHERE sp.student_id = ?
        `, [req.session.user.profile_id]);
        if (!rows.length) return res.status(404).send("Profile not found");
        res.render(view, { student: rows[0] });
    } catch (error) {
        console.error(error);
        res.status(500).send("Unable to load profile");
    }
}
app.get("/student/profile", (req, res) => showStudentProfile(req, res, "student-profile"));
app.get("/student/edit-profile", (req, res) => showStudentProfile(req, res, "edit-student-profile"));

app.get("/student/my-applications", async (req, res) => {
    try {
        const applications = await db.query(`
            SELECT a.*, o.title, e.company_name AS company, e.company_name
            FROM applications a JOIN opportunities o ON a.opportunity_id = o.opportunity_id
            JOIN employer_profiles e ON o.employer_id = e.employer_id
            WHERE a.student_id = ? ORDER BY a.application_date DESC
        `, [req.session.user.profile_id]);
        res.render("my-applications", { applications });
    } catch (error) {
        console.error(error);
        res.status(500).send("Unable to load applications");
    }
});

// Individual Opportunity Details
app.get("/opportunities/:id", async function(req, res) {
    try {
        const opportunityId = req.params.id;

        const results = await db.query(`
            SELECT
                o.opportunity_id,
                o.title,
                o.description,
                o.location,
                o.deadline,
                o.status,
                e.company_name,
                e.company_description
            FROM opportunities o
            JOIN employer_profiles e
                ON o.employer_id = e.employer_id
            WHERE o.opportunity_id = ?
        `, [opportunityId]);

        if (results.length === 0) {
            return res.status(404).send("Opportunity not found");
        }

        const skills = await db.query(`
            SELECT s.skill_name
            FROM opportunity_skills os
            JOIN skills s
                ON os.skill_id = s.skill_id
            WHERE os.opportunity_id = ?
        `, [opportunityId]);

        res.render("opportunity-details", {
            title: "Opportunity Details",
            opportunity: results[0],
            skills: skills
        });

    } catch (error) {
        console.error("Opportunity details error:", error);
        res.status(500).send("Unable to load opportunity details");
    }
});



// Goodbye route
app.get("/goodbye", function(req, res) {
    res.send("Goodbye world!");
});

// Show application form
app.get("/applications/new/:id", async function(req, res) {
    try {
        const opportunityId = req.params.id;

        const results = await db.query(`
            SELECT opportunity_id, title, status
            FROM opportunities
            WHERE opportunity_id = ?
        `, [opportunityId]);

        if (results.length === 0) {
            return res.status(404).send("Opportunity not found");
        }

        if (results[0].status !== "open") {
            return res.status(400).send("This opportunity is closed");
        }

        res.render("application-form", {
            title: "Apply for Opportunity",
            opportunity: results[0]
        });

    } catch (error) {
        console.error(error);
        res.status(500).send("Unable to load application form");
    }
});

// Submit student application
app.post("/applications/submit/:id", async function(req, res) {
    try {
        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "student") {
            return res.status(403).send("Access denied");
        }

        const studentId = req.session.user.profile_id;
        const opportunityId = req.params.id;
        const coverLetter = req.body.cover_letter;

        if (!coverLetter || !coverLetter.trim()) {
            return res.status(400).send("Please enter a cover letter");
        }

        const opportunity = await db.query(`
            SELECT opportunity_id
            FROM opportunities
            WHERE opportunity_id = ? AND status = 'open'
        `, [opportunityId]);

        if (opportunity.length === 0) {
            return res.status(400).send("Opportunity is unavailable");
        }

        await db.query(`
            INSERT INTO applications
            (student_id, opportunity_id, cover_letter,
            application_status, application_date)
            VALUES (?, ?, ?, 'applied', NOW())
        `, [studentId, opportunityId, coverLetter.trim()]);

        res.redirect("/student/my-applications");

    } catch (error) {
        console.error("Application submission error:", error);

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(400).send(
                "You have already applied for this opportunity."
            );
        }

        res.status(500).send("Unable to submit application");
    }
});

app.get("/student/application-details/:id", async (req, res) => {
    try {
        const rows = await db.query(`
            SELECT a.*, o.title, o.location, o.description, e.company_name AS company
            FROM applications a JOIN opportunities o ON a.opportunity_id = o.opportunity_id
            JOIN employer_profiles e ON o.employer_id = e.employer_id
            WHERE a.application_id = ? AND a.student_id = ?
        `, [req.params.id, req.session.user.profile_id]);
        if (!rows.length) return res.status(404).send("Application not found");
        res.render("application-details", { application: rows[0] });
    } catch (error) {
        console.error(error);
        res.status(500).send("Unable to load application");
    }
});

// Employer Dashboard
app.get("/employer/dashboard", async function(req, res) {
    try {
        // Logged-in employer
        const employerId = req.session.user.profile_id;

        const employer = await db.query(`
            SELECT *
            FROM employer_profiles
            WHERE employer_id = ?
        `, [employerId]);

        if (employer.length === 0) {
            return res.status(404).send("Employer not found");
        }

        const opportunities = await db.query(`
            SELECT *
            FROM opportunities
            WHERE employer_id = ?
            ORDER BY created_at DESC
        `, [employerId]);

        const applications = await db.query(`
            SELECT a.*
            FROM applications a
            JOIN opportunities o
                ON a.opportunity_id = o.opportunity_id
            WHERE o.employer_id = ?
        `, [employerId]);

        const openOpportunities = opportunities.filter(
            opportunity => opportunity.status === "open"
        ).length;

        res.render("employer-dashboard", {
            title: "Employer Dashboard",
            employer: employer[0],
            opportunities: opportunities,
            applications: applications,
            openOpportunities: openOpportunities
        });

    } catch (error) {
        console.error("Employer dashboard error:", error);
        res.status(500).send("Unable to load employer dashboard");
    }
});

// Display Create Opportunity Form
app.get("/employer/opportunities/new", function(req, res) {
    res.render("create-opportunity", {
        title: "Create Opportunity"
    });
});

// Create New Opportunity
app.post("/employer/opportunities/create", async function(req, res) {
    try {
        const employerId = req.session.user.profile_id;

        const { title, description, location, deadline } = req.body;

        if (![title, description, location, deadline].every(
            value => typeof value === "string" && value.trim()
        )) {
            return res.status(400).send("Please complete all fields");
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
            return res.status(400).send("Invalid deadline");
        }

        const today = new Date().toISOString().slice(0, 10);

        if (deadline < today) {
            return res.status(400).send("Deadline cannot be in the past");
        }

        await db.query(`
            INSERT INTO opportunities
            (
                employer_id,
                title,
                description,
                location,
                deadline,
                status
            )
            VALUES (?, ?, ?, ?, ?, 'open')
        `, [
            employerId,
            title.trim(),
            description.trim(),
            location.trim(),
            deadline
        ]);

        res.redirect("/employer/dashboard");

    } catch (error) {
        console.error("Create opportunity error:", error);
        res.status(500).send("Unable to create opportunity");
    }
});

// Display Edit Opportunity Form
app.get("/employer/opportunities/edit/:id", async function(req, res) {
    try {
        const employerId = req.session.user.profile_id;
        const opportunityId = req.params.id;

        const results = await db.query(`
            SELECT *,
                DATE_FORMAT(deadline, '%Y-%m-%d')
                AS formatted_deadline
            FROM opportunities
            WHERE opportunity_id = ?
            AND employer_id = ?
        `, [opportunityId, employerId]);

        if (results.length === 0) {
            return res.status(404).send("Opportunity not found");
        }

        res.render("edit-opportunity", {
            title: "Edit Opportunity",
            opportunity: results[0]
        });

    } catch (error) {
        console.error("Edit opportunity error:", error);
        res.status(500).send("Unable to load opportunity");
    }
});

// Update Opportunity
app.post("/employer/opportunities/edit/:id", async function(req, res) {
    try {
        const employerId = req.session.user.profile_id;
        const opportunityId = req.params.id;

        const { title, description, location, deadline } = req.body;

        if (![title, description, location, deadline].every(
            value => typeof value === "string" && value.trim()
        )) {
            return res.status(400).send("Please complete all fields");
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
            return res.status(400).send("Invalid deadline");
        }

        const today = new Date().toISOString().slice(0, 10);

        if (deadline < today) {
            return res.status(400).send("Deadline cannot be in the past");
        }

        const result = await db.query(`
            UPDATE opportunities
            SET title = ?,
                description = ?,
                location = ?,
                deadline = ?
            WHERE opportunity_id = ?
            AND employer_id = ?
        `, [
            title.trim(),
            description.trim(),
            location.trim(),
            deadline,
            opportunityId,
            employerId
        ]);

        if (result.affectedRows === 0) {
            return res.status(404).send("Opportunity not found");
        }

        res.redirect("/employer/dashboard");

    } catch (error) {
        console.error("Update opportunity error:", error);
        res.status(500).send("Unable to update opportunity");
    }
});

// Close Opportunity
app.post("/employer/opportunities/close/:id", async function(req, res) {
    try {
        const employerId = req.session.user.profile_id;
        const opportunityId = req.params.id;

        const result = await db.query(`
            UPDATE opportunities
            SET status = 'closed'
            WHERE opportunity_id = ?
            AND employer_id = ?
            AND status = 'open'
        `, [opportunityId, employerId]);

        if (result.affectedRows === 0) {
            return res.status(404).send("Open opportunity not found");
        }

        res.redirect("/employer/dashboard");

    } catch (error) {
        console.error("Close opportunity error:", error);
        res.status(500).send("Unable to close opportunity");
    }
});

// Delete only owned opportunities without dependent records.
app.post("/employer/opportunities/delete/:id", async (req, res) => {
    try {
        const opportunityId = req.params.id;
        const employerId = req.session?.user?.profile_id;

        if (!employerId) {
            return res.status(403).send("Access denied");
        }

        // Check opportunity ownership
        const opportunities = await db.query(`
            SELECT * FROM opportunities
            WHERE opportunity_id = ? AND employer_id = ?
        `, [opportunityId, employerId]);

        if (opportunities.length === 0) {
            return res.status(404).send("Opportunity not found");
        }

        // Check for existing applications
        const applications = await db.query(`
            SELECT * FROM applications
            WHERE opportunity_id = ?
        `, [opportunityId]);

        if (applications.length > 0) {
            return res.status(409).send(
                "This opportunity has applications. Close it instead."
            );
        }

        // Delete skill matching records
        await db.query(`
            DELETE FROM skill_matches
            WHERE opportunity_id = ?
        `, [opportunityId]);

        // Delete associated opportunity skills
        await db.query(`
            DELETE FROM opportunity_skills
            WHERE opportunity_id = ?
        `, [opportunityId]);

        // Delete the opportunity
        const result = await db.query(`
            DELETE FROM opportunities
            WHERE opportunity_id = ? AND employer_id = ?
        `, [opportunityId, employerId]);

        if (!result.affectedRows) {
            return res.status(409).send("Opportunity could not be deleted");
        }

        res.redirect("/employer/dashboard");

    } catch (error) {
        console.error("Delete opportunity error:", error);
        res.status(500).send("Unable to delete opportunity");
    }
});

// Registration Page
app.get("/register", (req, res) => {
    res.render("register", { title: "Register" });
});

// Register User
app.post("/register", async (req, res) => {
    try {
        const { name, email, password, role, company_name } = req.body;

        if (![name, email, password].every(v => typeof v === "string" && v.trim()) || password.length < 8 ||
            Buffer.byteLength(password, "utf8") > 72) {
            return res.status(400).send("Invalid registration details");
        }

        if (!["student", "employer"].includes(role)) {
            return res.status(400).send("Invalid role");
        }

        if (role === "employer" && (typeof company_name !== "string" || !company_name.trim())) {
            return res.status(400).send("Company name is required");
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const result = await db.query(`
            INSERT INTO users
            (name, email, password_hash, role)
            VALUES (?, ?, ?, ?)
        `, [name, email.trim().toLowerCase(), passwordHash, role]);

        const userId = result.insertId;

        try {
            if (role === "student") {
                await db.query(`
                    INSERT INTO student_profiles (user_id)
                    VALUES (?)
                `, [userId]);
            } else {
                await db.query(`
                    INSERT INTO employer_profiles
                    (user_id, company_name)
                    VALUES (?, ?)
                `, [userId, company_name.trim()]);
            }
        } catch (error) {
            await db.query(
                "DELETE FROM users WHERE user_id = ?",
                [userId]
            );
            throw error;
        }

        res.redirect("/login");

    } catch (error) {
        console.error(error);

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).send("Email already registered");
        }

        res.status(500).send("Registration failed");
    }
});

// Login Page
app.get("/login", (req, res) => {
    res.render("login", { title: "Login" });
});

// Login User
app.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (typeof email !== "string" ||
            typeof password !== "string") {
            return res.status(400).send("Invalid login details");
        }

        const users = await db.query(`
            SELECT * FROM users WHERE email = ?
        `, [email.trim().toLowerCase()]);

        const user = users[0];

        if (!user || !await bcrypt.compare(password, user.password_hash)) {
            return res.status(401).send("Invalid email or password");
        }

        if (!["student", "employer"].includes(user.role)) {
            return res.status(403).send("Unsupported account type");
        }

        const profiles = user.role === "student"
            ? await db.query(
                "SELECT student_id AS profile_id FROM student_profiles WHERE user_id = ?",
                [user.user_id]
            )
            : await db.query(
                "SELECT employer_id AS profile_id FROM employer_profiles WHERE user_id = ?",
                [user.user_id]
            );

        if (!profiles.length) {
            return res.status(403).send("Profile not found");
        }

        req.session.regenerate(error => {
            if (error) {
                return res.status(500).send("Login failed");
            }

            req.session.user = {
                user_id: user.user_id,
                name: user.name,
                role: user.role,
                profile_id: profiles[0].profile_id
            };

            req.session.save(error => {
                if (error) {
                    return res.status(500).send("Login failed");
                }

                res.redirect(
                    user.role === "student"
                        ? "/student/dashboard"
                        : "/employer/dashboard"
                );
            });
        });

    } catch (error) {
        console.error(error);
        res.status(500).send("Login failed");
    }
});

// Logout
app.post("/logout", (req, res) => {
    req.session.destroy(error => {
        if (error) {
            return res.status(500).send("Logout failed");
        }

        res.clearCookie("connect.sid");
        res.redirect("/login");
    });
});
app.post("/employer/opportunities/delete/:id", async function(req, res) {
    try {
        const opportunityId = req.params.id;

        const employerId = req.session?.employer_id;

        if (!employerId) {
            return res.status(403).send("Access denied.");
        }

        const sql = `
            DELETE FROM opportunities
            WHERE opportunity_id = ?
            AND employer_id = ?
        `;

        const result = await db.query(sql, [
            opportunityId,
            employerId
        ]);

        if (result.affectedRows === 0) {
            return res.status(404).send("Opportunity not found.");
        }

        res.redirect("/employer-dashboard");

    } catch (error) {
        console.error("Delete error:", error);

        res.status(500).send(
            "Unable to delete opportunity."
        );
    }
});
app.post("/student/applications/withdraw/:id", async (req, res) => {
    try {
        const applicationId = req.params.id;
        const studentId = req.session?.user?.profile_id;

        if (!studentId) {
            return res.status(403).send("Access denied");
        }

        const result = await db.query(`
            DELETE FROM applications
            WHERE application_id = ?
            AND student_id = ?
            AND application_status = 'applied'
        `, [applicationId, studentId]);

        if (result.affectedRows === 0) {
            return res.status(409).send(
                "Application not found or cannot be withdrawn."
            );
        }

        res.redirect("/student/dashboard");

    } catch (error) {
        console.error("Withdraw application error:", error);
        res.status(500).send("Unable to withdraw application");
    }
});
// Start server
app.listen(3000, function() {
    console.log("TalentBridge running at http://127.0.0.1:3000/");
});