import express from "express"
import { createProject, deleteProject, getProjectById, getProjects, getStarredProjects, togglestar } from "../controllers/project.controller.js"
const router=express.Router()

router.post("/",createProject)
router.get("/",getProjects)
router.get("/starred",getStarredProjects)
router.get("/:id",getProjectById)
router.patch("/:id",togglestar)
router.delete("/:id",deleteProject)

export default router